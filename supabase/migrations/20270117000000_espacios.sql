-- =============================================================================
-- La Hermandad del Alba · las habitaciones de «HDA · Espacios» en la app
--
--   · El módulo (hermandad-sync 1.8.0, foundry/src/espacios.ts) sube cada
--     habitación como se ve en el visor de Espacios (foundry_espacios): el
--     fondo, cada posición con su mueble y los que se pueden poner ahí (ya
--     colocados), las piezas expuestas, sus textos de inspección y qué puede
--     hacer cada personaje de Foundry:
--       acceso = {actor: {visit, inspect, deposit, withdraw, decorate, admin, propia}}
--     (`propia`: es el personaje asociado o uno del usuario propietario).
--     Solo el Foundry principal de la campaña, como los cofres.
--   · Las imágenes van al bucket del Codex (codex_recursos, por su ruta).
--   · El jugador (get_mis_espacios) ve las que puede visitar su personaje; las
--     suyas primero. Con permiso de decorar cambia los muebles
--     (espacio_decorar) y, si la administra, el nombre (espacio_renombrar). Se
--     apunta ya en la app y va a Foundry por la cola (op «espacio»), donde el
--     módulo vuelve a mirar el permiso.
--
-- Va después de 20270116000000_conjuros.sql. Idempotente.
-- =============================================================================

create table if not exists public.espacios (
  id         text primary key check (id ~ '^[A-Za-z0-9]{1,32}$'),
  campana_id text not null references public.campanas (id) on delete cascade,
  nombre     text not null,
  categoria  text,
  titular    text,
  almacen    text,                          -- el actor del cofre (Item Piles)
  datos      jsonb not null default '{}',   -- {fondo, posiciones: [{id, nombre, actual, opciones: [{id, nombre, piezas}]}], expuestas}
  textos     jsonb not null default '{}',   -- {pieza: texto de inspección}
  acceso     jsonb not null default '{}',   -- {actor: {visit, inspect, deposit, withdraw, decorate, admin, propia}}
  rutas      text[] not null default '{}',  -- las imágenes (rutas de Foundry, como en codex_recursos)
  visto_at   timestamptz not null default now()
);
alter table public.espacios enable row level security;
drop policy if exists "master de campana" on public.espacios;
create policy "master de campana" on public.espacios for all to authenticated
  using (public.es_master_de(campana_id)) with check (public.es_master_de(campana_id));

alter table public.foundry_cola drop constraint if exists foundry_cola_op_check;
alter table public.foundry_cola add constraint foundry_cola_op_check
  check (op in ('oro', 'pg', 'crear_objeto', 'cambiar_objeto', 'borrar_objeto', 'conjuros', 'espacio'));

/* ------------------------------------------------------ desde el módulo -- */

-- Todas las habitaciones de una vez: las que ya no están se borran.
create or replace function public.foundry_espacios(p_clave text, p_espacios jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  con  public.foundry_claves := public.foundry_conexion(p_clave);
  camp text := con.campana_id;
  e    jsonb;
  ids  text[] := '{}';
begin
  if not con.principal then
    return 0;
  end if;
  if jsonb_typeof(p_espacios) <> 'array' or jsonb_array_length(p_espacios) > 100 or pg_column_size(p_espacios) > 4000000 then
    raise exception 'Habitaciones no válidas';
  end if;
  for e in select * from jsonb_array_elements(p_espacios) loop
    continue when coalesce(e ->> 'id', '') !~ '^[A-Za-z0-9]{1,32}$';
    continue when jsonb_typeof(e -> 'datos') is distinct from 'object'
      or jsonb_typeof(e -> 'datos' -> 'posiciones') is distinct from 'array'
      or pg_column_size(e) > 800000;
    ids := ids || (e ->> 'id');
    insert into public.espacios (id, campana_id, nombre, categoria, titular, almacen, datos, textos, acceso, rutas, visto_at)
    values (
      e ->> 'id', camp,
      left(coalesce(nullif(btrim(e ->> 'nombre'), ''), 'Habitación'), 80),
      left(nullif(btrim(coalesce(e ->> 'categoria', '')), ''), 40),
      left(nullif(btrim(coalesce(e ->> 'titular', '')), ''), 80),
      case when coalesce(e ->> 'almacen', '') ~ '^[A-Za-z0-9]{1,32}$' then e ->> 'almacen' end,
      e -> 'datos',
      case when jsonb_typeof(e -> 'textos') = 'object' then e -> 'textos' else '{}' end,
      case when jsonb_typeof(e -> 'acceso') = 'object' then e -> 'acceso' else '{}' end,
      coalesce(array(select left(x, 500) from jsonb_array_elements_text(
        case when jsonb_typeof(e -> 'rutas') = 'array' then e -> 'rutas' else '[]' end) x limit 500), '{}'),
      now())
    on conflict (id) do update set
      nombre = excluded.nombre, categoria = excluded.categoria, titular = excluded.titular, almacen = excluded.almacen,
      datos = excluded.datos, textos = excluded.textos, acceso = excluded.acceso, rutas = excluded.rutas, visto_at = now()
    where public.espacios.campana_id = excluded.campana_id;
  end loop;
  delete from public.espacios where campana_id = camp and not id = any (ids);
  return cardinality(ids);
end;
$$;

/* ------------------------------------------------------------ jugador -- */

-- El actor del jugador en el Foundry principal de su campaña (null: sin vincular).
create or replace function public.espacios_actor(p_jugador text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select a.actor_id
  from public.foundry_actores a
  join public.foundry_claves k on k.id = a.conexion_id and k.principal
  where a.jugador_id = p_jugador;
$$;

-- Qué puede hacer el personaje del jugador en una habitación ({} si nada).
create or replace function public.espacios_permiso(e public.espacios, p_actor text, p_que text)
returns boolean
language sql
immutable
as $$
  select p_actor is not null and coalesce((e.acceso -> p_actor ->> p_que)::boolean, false);
$$;

-- Las habitaciones que puede visitar el personaje del jugador: las suyas primero.
create or replace function public.get_mis_espacios(p_jugador text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  actor text := public.espacios_actor(p_jugador);
begin
  if actor is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'nombre', e.nombre, 'categoria', e.categoria, 'titular', e.titular,
      'permisos', e.acceso -> actor,
      'datos', e.datos,
      'textos', case when public.espacios_permiso(e, actor, 'inspect') then e.textos else '{}'::jsonb end,
      'recursos', coalesce((select jsonb_object_agg(r.ruta, r.url) from public.codex_recursos r
                            where r.campana_id = camp and r.ruta = any (e.rutas)), '{}'::jsonb),
      'pendiente', exists (select 1 from public.foundry_cola q
                           where q.jugador_id = p_jugador and q.op = 'espacio' and q.aplicada_at is null
                             and q.error is null and q.datos ->> 'espacio' = e.id),
      'visto_at', e.visto_at
    ) order by public.espacios_permiso(e, actor, 'propia') desc, e.nombre)
    from public.espacios e
    where e.campana_id = camp and public.espacios_permiso(e, actor, 'visit')
  ), '[]'::jsonb);
end;
$$;

-- Cambia los muebles: {posición: modelo o "empty"}. Se ve ya en la app; a Foundry, por la cola.
create or replace function public.espacio_decorar(p_jugador text, p_espacio text, p_muebles jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  actor text := public.espacios_actor(p_jugador);
  e     public.espacios;
  pos   jsonb;
  k     text;
  v     text;
  i     int;
begin
  select * into e from public.espacios where id = p_espacio and campana_id = camp for update;
  if e.id is null or not public.espacios_permiso(e, actor, 'visit') then
    raise exception 'No puedes entrar en esa habitación';
  end if;
  if not public.espacios_permiso(e, actor, 'decorate') then
    raise exception 'No puedes decorar esta habitación';
  end if;
  if jsonb_typeof(p_muebles) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_muebles)) not between 1 and 40 then
    raise exception 'Cambios no válidos';
  end if;
  pos := e.datos -> 'posiciones';
  for k, v in select key, value from jsonb_each_text(p_muebles) loop
    select t.n - 1 into i from jsonb_array_elements(pos) with ordinality t(p, n) where t.p ->> 'id' = k;
    if i is null then
      raise exception 'Esa posición ya no está en la habitación';
    end if;
    if v <> 'empty' and not exists (select 1 from jsonb_array_elements(pos -> i -> 'opciones') o where o ->> 'id' = v) then
      raise exception 'Ese mueble no se puede poner ahí';
    end if;
    pos := jsonb_set(pos, array[i::text, 'actual'], to_jsonb(v));
  end loop;
  update public.espacios set datos = jsonb_set(datos, '{posiciones}', pos) where id = e.id;
  perform public.foundry_encolar(p_jugador, 'espacio', jsonb_build_object('espacio', e.id, 'muebles', p_muebles));
end;
$$;

-- Cambia el nombre (quien la administra). Igual: ya en la app y a Foundry por la cola.
create or replace function public.espacio_renombrar(p_jugador text, p_espacio text, p_nombre text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  camp   text := public.campana_asincrona(p_jugador);
  actor  text := public.espacios_actor(p_jugador);
  e      public.espacios;
  v_nombre text := btrim(coalesce(p_nombre, ''));
begin
  select * into e from public.espacios where id = p_espacio and campana_id = camp for update;
  if e.id is null or not public.espacios_permiso(e, actor, 'visit') then
    raise exception 'No puedes entrar en esa habitación';
  end if;
  if not public.espacios_permiso(e, actor, 'admin') then
    raise exception 'No administras esta habitación';
  end if;
  if char_length(v_nombre) not between 1 and 80 then
    raise exception 'El nombre, de 1 a 80 letras';
  end if;
  update public.espacios set nombre = v_nombre where id = e.id;
  perform public.foundry_encolar(p_jugador, 'espacio', jsonb_build_object('espacio', e.id, 'nombre', v_nombre));
end;
$$;

revoke execute on function public.foundry_espacios(text, jsonb) from public;
revoke execute on function public.espacios_actor(text) from public, anon, authenticated;
revoke execute on function public.espacios_permiso(public.espacios, text, text) from public, anon, authenticated;
revoke execute on function public.get_mis_espacios(text) from public;
revoke execute on function public.espacio_decorar(text, text, jsonb) from public;
revoke execute on function public.espacio_renombrar(text, text, text) from public;
grant execute on function public.foundry_espacios(text, jsonb) to anon, authenticated;
grant execute on function public.get_mis_espacios(text) to anon, authenticated;
grant execute on function public.espacio_decorar(text, text, jsonb) to anon, authenticated;
grant execute on function public.espacio_renombrar(text, text, text) to anon, authenticated;
