-- =============================================================================
-- Varias fichas por jugador (1:N) y un Foundry por máster.
--
-- 1. FICHAS DE UNA PERSONA. Cada ficha sigue siendo una fila de `jugadores`: de
--    ella cuelgan su ficha, su equipo y su oro, su retrato, su actor de Foundry,
--    lo que escribe en la crónica… Lo nuevo es `persona`: las filas de una misma
--    campaña con la misma `persona` son fichas de la misma persona.
--    - Solo una está activa a la vez (índice único): la PRINCIPAL, la que ve el
--      jugador y la que juega. Las demás quedan guardadas (activo = false): no
--      salen en la app del jugador, pero se siguen sincronizando con su Foundry.
--    - Una persona de baja es la que no tiene ninguna activa.
--    - `crear_ficha` (máster): otra ficha para la misma persona, guardada y con
--      sus respuestas del cuestionario (son de la persona).
--    - `hacer_principal` (máster; el «Ficha asignada» de una ficha guardada): la
--      elegida pasa a ser la principal, y asignada; la anterior se guarda. Los
--      avisos push de sus móviles y quién es en Discord pasan a la nueva.
--    - `ficha_principal` (jugador): el móvil que tenía elegida otra ficha de la
--      persona salta a la principal.
--    - Nombre y color son de la persona: cambiarlos en una ficha los cambia en
--      todas (trigger).
--
-- 2. UN FOUNDRY POR MÁSTER. `foundry_claves` pasa a tener una fila por Foundry
--    (un mundo, con su clave y su nombre). `principal` es el del máster de la
--    campaña; los demás son de otros másteres que juegan en el mismo mundo de
--    campaña (sus personajes pasan por la sede).
--    - Cada actor es de un Foundry (`foundry_actores.conexion_id`; la clave
--      primaria pasa a ser Foundry + actor, por si dos mundos comparten ids).
--    - Cada ficha se sincroniza con el Foundry de su actor: la cola de cambios
--      de la app va solo a ese.
--    - El tablón, los cofres y el Codex son del principal: lo que manden los
--      otros no hace nada, y el Codex no les deja subir imágenes.
--    - El módulo no cambia: lo distingue la clave.
--
-- Va después de pg_ocultos (y de todas las de la Hermandad: push, Discord…).
-- =============================================================================

/* ------------------------------------------------- 1. fichas de una persona -- */

alter table public.jugadores add column if not exists persona text;
update public.jugadores set persona = id where persona is null;
alter table public.jugadores alter column persona set not null;

-- Sin persona (un alta normal, o una app vieja): es la suya propia.
create or replace function public.jugador_persona()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.persona := coalesce(nullif(btrim(new.persona), ''), new.id);
  return new;
end;
$$;
drop trigger if exists jugador_persona on public.jugadores;
create trigger jugador_persona before insert on public.jugadores
  for each row execute function public.jugador_persona();

create unique index if not exists jugadores_una_principal on public.jugadores (campana_id, persona) where activo;
create index if not exists jugadores_persona on public.jugadores (campana_id, persona);

-- Nombre y color, de la persona: a todas sus fichas.
create or replace function public.jugador_persona_datos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.jugadores set nombre = new.nombre, color = new.color
  where campana_id = new.campana_id and persona = new.persona and id <> new.id
    and (nombre, color) is distinct from (new.nombre, new.color);
  return null;
end;
$$;
drop trigger if exists jugador_persona_datos on public.jugadores;
create trigger jugador_persona_datos after update of nombre, color on public.jugadores
  for each row when ((new.nombre, new.color) is distinct from (old.nombre, old.color))
  execute function public.jugador_persona_datos();

-- El jugador: ¿cuál es ahora la principal de la persona de esta ficha? (null: de baja)
create or replace function public.ficha_principal(p_jugador text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select o.id
  from public.jugadores j
  join public.jugadores o on o.campana_id = j.campana_id and o.persona = j.persona and o.activo
  where j.id = p_jugador
  limit 1;
$$;

-- El máster: otra ficha para la persona de p_de. Devuelve su id.
create or replace function public.crear_ficha(p_de text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  j     public.jugadores;
  base  text;
  nuevo text;
begin
  select * into j from public.jugadores where id = p_de;
  if not found then
    raise exception 'No existe ese jugador';
  end if;
  if not (public.es_master() or public.es_master_de(j.campana_id)) then
    raise exception 'Solo el máster';
  end if;
  if j.pnj then
    raise exception 'Una ficha de PNJ no tiene otras fichas';
  end if;

  -- El id, del nombre de la persona (nunca del personaje: en Roleros puede ser secreto).
  base := btrim(regexp_replace(translate(lower(j.nombre), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc'), '[^a-z0-9]+', '-', 'g'), '-');
  if base = '' then
    base := 'jugador';
  end if;
  base := left(base, 40);
  for n in 2..99 loop
    nuevo := base || '-' || n;
    continue when exists (select 1 from public.jugadores where id = nuevo);
    insert into public.jugadores (id, nombre, color, orden, activo, oro, campana_id, pnj, persona)
    values (nuevo, j.nombre, j.color, j.orden, false, 0, j.campana_id, false, j.persona);
    insert into public.cuestionario_resp (jugador_id, pregunta_id, respuesta)
    select nuevo, r.pregunta_id, r.respuesta from public.cuestionario_resp r where r.jugador_id = p_de;
    return nuevo;
  end loop;
  raise exception 'No se ha podido elegir un identificador libre';
end;
$$;

-- El máster: esta ficha pasa a ser la principal de su persona (y asignada).
create or replace function public.hacer_principal(p_jugador text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  j     public.jugadores;
  otras text[];
begin
  select * into j from public.jugadores where id = p_jugador for update;
  if not found then
    raise exception 'No existe esa ficha';
  end if;
  if not (public.es_master() or public.es_master_de(j.campana_id)) then
    raise exception 'Solo el máster';
  end if;

  select coalesce(array_agg(id), '{}') into otras
  from public.jugadores
  where campana_id = j.campana_id and persona = j.persona and id <> j.id;

  -- Primero se guarda la anterior: solo puede haber una activa.
  update public.jugadores set activo = false where id = any (otras) and activo;
  update public.jugadores set activo = true where id = j.id and not activo;
  update public.fichas set asignada = true where jugador_id = j.id and not asignada;

  -- Lo que es de la persona y no del personaje: los avisos de sus móviles y quién es en Discord.
  update public.suscripciones_push set jugador_id = j.id where jugador_id = any (otras);
  if not exists (select 1 from public.discord_autores where jugador_id = j.id) then
    update public.discord_autores set jugador_id = j.id
    where ctid = (select ctid from public.discord_autores where jugador_id = any (otras) limit 1);
  end if;
end;
$$;

revoke all on function public.ficha_principal(text) from public;
revoke all on function public.crear_ficha(text) from public;
revoke all on function public.hacer_principal(text) from public;
grant execute on function public.ficha_principal(text) to anon, authenticated;
grant execute on function public.crear_ficha(text) to authenticated;
grant execute on function public.hacer_principal(text) to authenticated;

/* --------------------------------------------------- 2. un Foundry por máster -- */

alter table public.foundry_claves add column if not exists id bigint generated by default as identity;
alter table public.foundry_claves add column if not exists nombre text not null default 'Foundry de la campaña';
-- Por defecto true: un alta a la antigua (upsert sin id) choca con el índice en vez de crear otro Foundry.
alter table public.foundry_claves add column if not exists principal boolean not null default true;

do $$
begin
  if exists (select 1 from pg_constraint
             where conrelid = 'public.foundry_claves'::regclass and conname = 'foundry_claves_pkey'
               and pg_get_constraintdef(oid) like '%campana_id%') then
    alter table public.foundry_claves drop constraint foundry_claves_pkey;
    alter table public.foundry_claves add constraint foundry_claves_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.foundry_claves'::regclass and conname = 'foundry_claves_nombre_check') then
    alter table public.foundry_claves add constraint foundry_claves_nombre_check check (char_length(btrim(nombre)) between 1 and 60);
  end if;
end;
$$;
create unique index if not exists foundry_claves_una_principal on public.foundry_claves (campana_id) where principal;
create unique index if not exists foundry_claves_hash_key on public.foundry_claves (hash);

alter table public.foundry_actores add column if not exists conexion_id bigint references public.foundry_claves (id) on delete cascade;
update public.foundry_actores a set conexion_id = c.id
from public.foundry_claves c
where a.conexion_id is null and c.campana_id = a.campana_id and c.principal;
alter table public.foundry_actores alter column conexion_id set not null;

do $$
begin
  if exists (select 1 from pg_constraint
             where conrelid = 'public.foundry_actores'::regclass and conname = 'foundry_actores_pkey'
               and pg_get_constraintdef(oid) not like '%conexion_id%') then
    alter table public.foundry_actores drop constraint foundry_actores_pkey;
    alter table public.foundry_actores add constraint foundry_actores_pkey primary key (conexion_id, actor_id);
  end if;
end;
$$;

-- El Foundry de una clave (y apunta que se ha usado).
create or replace function public.foundry_conexion(p_clave text)
returns public.foundry_claves
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.foundry_claves;
begin
  update public.foundry_claves set usada_at = now()
  where hash = encode(digest(coalesce(p_clave, ''), 'sha256'), 'hex')
  returning * into c;
  if c.id is null then
    raise exception 'Clave de Foundry no válida';
  end if;
  return c;
end;
$$;
revoke all on function public.foundry_conexion(text) from public;

create or replace function public.foundry_campana(p_clave text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.foundry_claves := public.foundry_conexion(p_clave);
begin
  return c.campana_id;
end;
$$;

-- Solo el Foundry principal: el del Codex (la función `codex`, que sube sus imágenes).
create or replace function public.foundry_principal(p_clave text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.foundry_claves := public.foundry_conexion(p_clave);
begin
  if not c.principal then
    raise exception 'Este Foundry no es el principal de la campaña: el tablón, los cofres y el Codex solo los sube el principal';
  end if;
  return c.campana_id;
end;
$$;
revoke all on function public.foundry_principal(text) from public;
grant execute on function public.foundry_principal(text) to service_role;

-- Los personajes, de cada Foundry los suyos.
create or replace function public.foundry_subir(p_clave text, p_actor text, p_nombre text, p_ficha jsonb, p_oro numeric, p_objetos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  con  public.foundry_claves := public.foundry_conexion(p_clave);
  camp text := con.campana_id;
  jug  text;
  asin boolean;
  o    jsonb;
  ids  text[] := '{}';
  cdx  text;
begin
  if p_actor !~ '^[A-Za-z0-9]{1,32}$' then
    raise exception 'Actor no válido';
  end if;
  if jsonb_typeof(p_ficha) <> 'object' or pg_column_size(p_ficha) > 300000 then
    raise exception 'Ficha no válida';
  end if;
  if jsonb_typeof(coalesce(p_objetos, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_objetos, '[]'::jsonb)) > 500 then
    raise exception 'Objetos no válidos';
  end if;

  insert into public.foundry_actores (conexion_id, actor_id, campana_id, nombre, visto_at)
  values (con.id, p_actor, camp, left(coalesce(nullif(btrim(p_nombre), ''), '¿?'), 80), now())
  on conflict (conexion_id, actor_id) do update set campana_id = excluded.campana_id, nombre = excluded.nombre, visto_at = now()
  returning jugador_id into jug;

  if jug is null then
    return 'sin_vincular';
  end if;
  if exists (select 1 from public.foundry_cola where jugador_id = jug and aplicada_at is null and error is null) then
    return 'espera';
  end if;

  perform set_config('roleros.desde_foundry', 'si', true);
  select c.asincrona into asin from public.jugadores j join public.campanas c on c.id = j.campana_id where j.id = jug;

  insert into public.fichas (jugador_id, datos, asignada, foundry_at)
  values (jug, p_ficha, coalesce(asin, false), now())
  on conflict (jugador_id) do update
    set datos = public.fusionar_ficha_foundry(public.fichas.datos, excluded.datos),
        asignada = public.fichas.asignada or coalesce(asin, false),
        foundry_at = now(), updated_at = now();

  if p_oro is not null and p_oro between 0 and 100000000 then
    update public.jugadores set oro = p_oro where id = jug and oro is distinct from p_oro;
  end if;

  for o in select * from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) loop
    continue when coalesce(o ->> 'id', '') = '' or btrim(coalesce(o ->> 'item', '')) = '';
    ids := ids || (o ->> 'id');
    cdx := case when coalesce(o ->> 'codex', '') ~ '^[A-Za-z0-9]{1,40}$' then o ->> 'codex' end;
    update public.inventario set
      item = left(btrim(o ->> 'item'), 200),
      cantidad = greatest(coalesce((o ->> 'cantidad')::int, 1), 1),
      notas = nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''),
      codex_id = cdx
    where jugador_id = jug and foundry_item_id = o ->> 'id';
    if not found then
      insert into public.inventario (jugador_id, item, cantidad, notas, visible, foundry_item_id, codex_id)
      values (jug, left(btrim(o ->> 'item'), 200), greatest(coalesce((o ->> 'cantidad')::int, 1), 1),
              nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''), true, o ->> 'id', cdx);
    end if;
  end loop;
  delete from public.inventario where jugador_id = jug and foundry_item_id is not null and not foundry_item_id = any (ids);
  perform public.enlazar_contenedores(jug, p_objetos);

  return 'ok';
end;
$$;

-- La cola: a cada Foundry, solo lo de las fichas vinculadas a sus actores.
-- (Las fichas guardadas también: se siguen sincronizando.)
create or replace function public.foundry_pendientes(p_clave text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  con  public.foundry_claves := public.foundry_conexion(p_clave);
  camp text := con.campana_id;
begin
  -- Lo que está en el petate de la app y nunca llegó a Foundry: a la cola.
  insert into public.foundry_cola (jugador_id, actor_id, op, datos)
  select i.jugador_id, a.actor_id, 'crear_objeto',
         jsonb_build_object('inventario_id', i.id, 'item', i.item, 'cantidad', i.cantidad, 'notas', i.notas, 'ingles', i.ingles, 'codex', i.codex_id)
  from public.inventario i
  join public.jugadores j on j.id = i.jugador_id and j.campana_id = camp
  join public.foundry_actores a on a.jugador_id = i.jugador_id and a.conexion_id = con.id
  where i.visible and i.foundry_item_id is null
    and not exists (select 1 from public.foundry_cola q
                    where q.op = 'crear_objeto' and q.datos ->> 'inventario_id' = i.id::text)
  order by i.id;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'actor', c.actor_id, 'op', c.op, 'datos', c.datos) order by c.id)
    from public.foundry_cola c
    join public.jugadores j on j.id = c.jugador_id and j.campana_id = camp
    join public.foundry_actores a on a.jugador_id = c.jugador_id and a.conexion_id = con.id
    where c.aplicada_at is null and c.error is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.foundry_hecho(p_clave text, p_id bigint, p_error text default null, p_item_id text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  con  public.foundry_claves := public.foundry_conexion(p_clave);
  camp text := con.campana_id;
  c    public.foundry_cola;
begin
  select q.* into c from public.foundry_cola q
  join public.jugadores j on j.id = q.jugador_id and j.campana_id = camp
  join public.foundry_actores a on a.jugador_id = q.jugador_id and a.conexion_id = con.id
  where q.id = p_id for update of q;
  if not found then
    return;
  end if;

  if p_error is not null then
    update public.foundry_cola set error = left(p_error, 500) where id = p_id;
    return;
  end if;

  perform set_config('roleros.desde_foundry', 'si', true);
  update public.foundry_cola set aplicada_at = now() where id = p_id;
  if c.op = 'crear_objeto' and p_item_id is not null then
    update public.inventario set foundry_item_id = left(p_item_id, 80)
    where id = (c.datos ->> 'inventario_id')::bigint and jugador_id = c.jugador_id;
  end if;
end;
$$;

create or replace function public.foundry_propios(p_clave text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  con  public.foundry_claves := public.foundry_conexion(p_clave);
  camp text := con.campana_id;
begin
  return jsonb_build_object(
    'actores', coalesce((
      select jsonb_agg(a.actor_id order by a.actor_id)
      from public.foundry_actores a
      join public.jugadores j on j.id = a.jugador_id and j.campana_id = camp
      where a.conexion_id = con.id
    ), '[]'::jsonb),
    'objetos', coalesce((
      select jsonb_agg(jsonb_build_object('actor', a.actor_id, 'id', i.foundry_item_id, 'descripcion', i.descripcion, 'bonos', i.bonos) order by i.id)
      from public.inventario i
      join public.jugadores j on j.id = i.jugador_id and j.campana_id = camp
      join public.foundry_actores a on a.jugador_id = i.jugador_id and a.conexion_id = con.id
      where i.visible and i.foundry_item_id is not null
        and (nullif(btrim(coalesce(i.descripcion, '')), '') is not null or i.bonos <> '[]'::jsonb)
    ), '[]'::jsonb)
  );
end;
$$;

-- El tablón, los cofres y el Codex: solo el principal. Lo de los otros no hace nada
-- (sin error, para que su módulo no avise en cada vuelta).
create or replace function public.foundry_misiones(p_clave text, p_misiones jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  con   public.foundry_claves := public.foundry_conexion(p_clave);
  camp  text := con.campana_id;
  m     jsonb;
  i     int := 0;
  ref   text;
  refs  text[] := '{}';
  est   text;
  vis   boolean;
  det   jsonb;
  t     text;
begin
  if not con.principal then
    return 0;
  end if;
  if jsonb_typeof(p_misiones) <> 'array' or jsonb_array_length(p_misiones) > 300 or pg_column_size(p_misiones) > 1000000 then
    raise exception 'Misiones no válidas';
  end if;
  for m in select * from jsonb_array_elements(p_misiones) loop
    i := i + 1;
    t := left(btrim(coalesce(m ->> 'title', '')), 120);
    continue when t = '';
    ref := left(coalesce(nullif(btrim(coalesce(m ->> 'code', '')), ''), 'titulo:' || lower(t)), 160);
    continue when ref = any (refs);
    refs := refs || ref;
    est := case m ->> 'status' when 'active' then 'en_curso' when 'completed' then 'cumplida' when 'failed' then 'fallida' else 'abierta' end;
    vis := coalesce(m ->> 'status', 'available') in ('available', 'active');
    det := jsonb_strip_nulls(jsonb_build_object(
      'codigo', nullif(btrim(coalesce(m ->> 'code', '')), ''),
      'tipo', nullif(btrim(coalesce(m ->> 'type', '')), ''),
      'solicitante', nullif(btrim(coalesce(m ->> 'requester', '')), ''),
      'ubicacion', nullif(btrim(coalesce(m ->> 'location', '')), ''),
      'riesgo', nullif(btrim(coalesce(m ->> 'risk', '')), ''),
      'grupo', nullif(btrim(coalesce(m ->> 'groupSize', '')), ''),
      'observaciones', left(nullif(btrim(coalesce(m ->> 'notes', '')), ''), 2000),
      'restricciones', left(nullif(btrim(coalesce(m ->> 'restrictions', '')), ''), 2000),
      'fecha', left(nullif(btrim(coalesce(m ->> 'date', '')), ''), 80),
      'oficial', left(nullif(btrim(coalesce(m ->> 'official', '')), ''), 120)
    ));

    insert into public.misiones (campana_id, foundry_ref, titulo, descripcion, recompensa, nivel, estado, visible, orden, detalles)
    values (camp, ref, t,
            left(nullif(btrim(coalesce(m ->> 'summary', '')), ''), 4000),
            left(nullif(btrim(coalesce(m ->> 'reward', '')), ''), 300),
            left(nullif(btrim(coalesce(m ->> 'level', '')), ''), 40),
            est, vis, i, det)
    on conflict (campana_id, foundry_ref) where foundry_ref is not null do update set
      titulo = excluded.titulo, descripcion = excluded.descripcion, recompensa = excluded.recompensa,
      nivel = excluded.nivel, estado = excluded.estado, visible = excluded.visible, orden = excluded.orden,
      detalles = excluded.detalles
    -- Solo si cambia algo: cada cambio vuelve a publicar el anuncio en Discord.
    where (public.misiones.titulo, public.misiones.descripcion, public.misiones.recompensa, public.misiones.nivel,
           public.misiones.estado, public.misiones.visible, public.misiones.orden, public.misiones.detalles)
      is distinct from
          (excluded.titulo, excluded.descripcion, excluded.recompensa, excluded.nivel,
           excluded.estado, excluded.visible, excluded.orden, excluded.detalles);
  end loop;

  -- Lo que ya no está en el tablón de Foundry se descuelga.
  update public.misiones set visible = false
  where campana_id = camp and foundry_ref is not null and visible and not foundry_ref = any (refs);
  return cardinality(refs);
end;
$$;

create or replace function public.foundry_cofres(p_clave text, p_cofres jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  con  public.foundry_claves := public.foundry_conexion(p_clave);
  camp text := con.campana_id;
  c    jsonb;
  ids  text[] := '{}';
begin
  if not con.principal then
    return 0;
  end if;
  if jsonb_typeof(p_cofres) <> 'array' or jsonb_array_length(p_cofres) > 200 or pg_column_size(p_cofres) > 1000000 then
    raise exception 'Cofres no válidos';
  end if;
  for c in select * from jsonb_array_elements(p_cofres) loop
    continue when coalesce(c ->> 'id', '') !~ '^[A-Za-z0-9.]{1,80}$';
    continue when jsonb_typeof(coalesce(c -> 'objetos', '[]')) <> 'array' or jsonb_array_length(coalesce(c -> 'objetos', '[]')) > 500;
    ids := ids || (c ->> 'id');
    insert into public.cofres (actor_id, campana_id, nombre, espacio, oro, objetos, actores, visto_at)
    values (
      c ->> 'id', camp,
      left(coalesce(nullif(btrim(c ->> 'nombre'), ''), 'Cofre'), 80),
      left(nullif(btrim(coalesce(c ->> 'espacio', '')), ''), 80),
      least(greatest(coalesce((c ->> 'oro')::numeric, 0), 0), 100000000),
      coalesce(c -> 'objetos', '[]'),
      coalesce(array(select left(x, 40) from jsonb_array_elements_text(coalesce(c -> 'actores', '[]')) x limit 20), '{}'),
      now())
    on conflict (actor_id) do update set
      campana_id = excluded.campana_id, nombre = excluded.nombre, espacio = excluded.espacio, oro = excluded.oro,
      objetos = excluded.objetos, actores = excluded.actores, visto_at = now();
  end loop;
  delete from public.cofres where campana_id = camp and not actor_id = any (ids);
  return cardinality(ids);
end;
$$;

-- Los cofres son del Foundry principal: cuentan sus actores, no los de otro mundo.
create or replace function public.get_mis_cofres(p_jugador text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  con  bigint := (select id from public.foundry_claves where campana_id = camp and principal);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.actor_id, 'nombre', c.nombre, 'espacio', c.espacio, 'oro', c.oro, 'objetos', c.objetos,
      'compartido', (select count(distinct a.jugador_id) from public.foundry_actores a
                     where a.conexion_id = con and a.actor_id = any (c.actores) and a.jugador_id is not null) > 1,
      'visto_at', c.visto_at
    ) order by c.nombre)
    from public.cofres c
    where c.campana_id = camp
      and exists (select 1 from public.foundry_actores a
                  where a.conexion_id = con and a.jugador_id = p_jugador and a.actor_id = any (c.actores))
  ), '[]'::jsonb);
end;
$$;

create or replace function public.foundry_codex(p_clave text, p_doc jsonb, p_lectores text[] default '{}'::text[])
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  con  public.foundry_claves := public.foundry_conexion(p_clave);
  camp text := con.campana_id;
  lect text[];
  et   text[];
begin
  if not con.principal then
    return 'ok';
  end if;
  if jsonb_typeof(p_doc) <> 'object' or coalesce(p_doc ->> 'id', '') !~ '^[A-Za-z0-9]{1,40}$' then
    raise exception 'Documento no válido';
  end if;
  if pg_column_size(p_doc) > 4000000 or jsonb_typeof(coalesce(p_doc -> 'paginas', '[]')) <> 'array'
     or jsonb_array_length(coalesce(p_doc -> 'paginas', '[]')) > 1000 then
    raise exception 'Documento demasiado grande';
  end if;
  select coalesce(array_agg(distinct a.jugador_id), '{}') into lect
  from public.foundry_actores a join public.jugadores j on j.id = a.jugador_id and j.campana_id = camp
  where a.conexion_id = con.id and a.actor_id = any (coalesce(p_lectores, '{}'));
  select coalesce(array_agg(left(x, 60)), '{}') into et
  from jsonb_array_elements_text(case when jsonb_typeof(p_doc -> 'etiquetas') = 'array' then p_doc -> 'etiquetas' else '[]' end) x
  where btrim(x) <> '';

  insert into public.codex_documentos as d (
    id, campana_id, titulo, categoria, carpeta, resumen, propietario, etiquetas, portada, escena, contraportada,
    plantilla, area, areas_libro, paginas, solo_inventario, lectores_foundry, foundry_at
  ) values (
    p_doc ->> 'id', camp, left(coalesce(nullif(btrim(p_doc ->> 'titulo'), ''), 'Sin título'), 200),
    case when p_doc ->> 'categoria' in ('book', 'letter', 'scroll', 'map', 'note') then p_doc ->> 'categoria' else 'note' end,
    coalesce((select array_agg(left(x, 120)) from jsonb_array_elements_text(
      case when jsonb_typeof(p_doc -> 'carpeta') = 'array' then p_doc -> 'carpeta' else '[]' end) x), '{}'),
    left(p_doc ->> 'resumen', 4000), left(p_doc ->> 'propietario', 200), et,
    left(p_doc ->> 'portada', 500), left(p_doc ->> 'escena', 500), left(p_doc ->> 'contraportada', 500),
    left(p_doc ->> 'plantilla', 500),
    case when jsonb_typeof(p_doc -> 'area') = 'object' then p_doc -> 'area' end,
    case when jsonb_typeof(p_doc -> 'areas_libro') = 'object' then p_doc -> 'areas_libro' end,
    coalesce(p_doc -> 'paginas', '[]'), coalesce((p_doc ->> 'solo_inventario')::boolean, false), lect, now()
  )
  on conflict (id) do update set
    titulo = excluded.titulo, categoria = excluded.categoria, carpeta = excluded.carpeta, resumen = excluded.resumen,
    propietario = excluded.propietario, etiquetas = excluded.etiquetas, portada = excluded.portada,
    escena = excluded.escena, contraportada = excluded.contraportada, plantilla = excluded.plantilla,
    area = excluded.area, areas_libro = excluded.areas_libro, paginas = excluded.paginas,
    solo_inventario = excluded.solo_inventario, lectores_foundry = excluded.lectores_foundry, foundry_at = now()
  where d.campana_id = excluded.campana_id;
  return 'ok';
end;
$$;

create or replace function public.foundry_codex_conservar(p_clave text, p_ids text[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  con public.foundry_claves := public.foundry_conexion(p_clave);
  n   int;
begin
  if not con.principal then
    return 0;
  end if;
  delete from public.codex_documentos where campana_id = con.campana_id and not (id = any (coalesce(p_ids, '{}')));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Con error a propósito: el módulo la pide antes de subir imágenes, y así no sube ninguna.
create or replace function public.foundry_codex_recursos(p_clave text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  camp text := public.foundry_principal(p_clave);
begin
  return (select coalesce(jsonb_object_agg(ruta, coalesce(etag, '')), '{}'::jsonb)
          from public.codex_recursos where campana_id = camp);
end;
$$;
