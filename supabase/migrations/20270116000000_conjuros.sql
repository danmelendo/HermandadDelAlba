-- =============================================================================
-- Conjuros del día: preparar, lanzar y descansar desde la app.
--
-- 1. CATÁLOGO (`conjuros_catalogo`): los conjuros de los compendios de Foundry
--    (pf1, con la traducción de pf1e-es), con el nivel de cada clase
--    (`clases`: {"cleric": 3, "warpriest": 3}). Lo carga el script
--    scripts/foundry-conjuros.mjs; no está en el repositorio. Se lee por
--    `catalogo_conjuros` (la lista de una clase, sin texto) y `catalogo_conjuro`
--    (uno, entero).
--
-- 2. EN LA FICHA (todo dentro de fichas.datos):
--    - magia.libros.<libro>: clase (la etiqueta de pf1: «warpriest»), nombre,
--      tipo (divine, arcane…), modo (prepared, spontaneous, hybrid), lista (true
--      si conoce toda la lista de su clase: lo que deja de preparar se quita de
--      la ficha), espacios {"0": 5, "1": 5…} (por día) y gastados {"1": 2} (los
--      espacios gastados hoy, en espontáneos e híbridos).
--    - conjuros.<clave>: además de nombre, nivel y texto, libro, uuid (el del
--      compendio), fid (el id del objeto en el actor de Foundry), preparado (las
--      veces) y lanzados (los de hoy).
--    - magia.descanso_at: el último descanso.
--
-- 3. EL JUGADOR (anon, validado aquí; su ficha asignada y activa, sin ficha
--    secreta):
--    - preparar_conjuros(jugador, libro, [{clave | uuid, veces}]): lo preparado
--      en ese libro, entero. Cada uno, de su libro o de la lista de su clase en
--      el catálogo; no más que los espacios de cada nivel. Lo nuevo se copia del
--      catálogo (nombre, nivel y texto). Lo ya lanzado sigue lanzado.
--    - lanzar_conjuro(jugador, clave, deshacer): uno menos (o uno más, si se
--      equivocó). Los de nivel 0, a voluntad.
--    - descansar_conjuros(jugador): todo vuelve a estar por lanzar.
--
-- 4. FOUNDRY: si la ficha está vinculada, cada cambio encola un `conjuros` con
--    el estado entero (los libros y los conjuros con libro): el módulo (1.7.0)
--    lo aplica al actor y, al subirlo, vuelve igual. Solo queda el último.
-- =============================================================================

create table if not exists public.conjuros_catalogo (
  uuid           text primary key,             -- Compendium.pf1.spells.Item.<id>
  nombre         text not null,
  ingles         text,
  escuela        text,
  clases         jsonb not null default '{}'::jsonb,
  dominios       jsonb not null default '{}'::jsonb,
  datos          jsonb not null default '{}'::jsonb, -- tiempo, alcance, objetivo, área, duración, salvación, RC, componentes
  texto          text not null default '',
  actualizado_at timestamptz not null default now()
);
alter table public.conjuros_catalogo enable row level security;
create index if not exists conjuros_catalogo_clases on public.conjuros_catalogo using gin (clases);

alter table public.foundry_cola drop constraint if exists foundry_cola_op_check;
alter table public.foundry_cola add constraint foundry_cola_op_check
  check (op in ('oro', 'pg', 'crear_objeto', 'cambiar_objeto', 'borrar_objeto', 'conjuros'));

/* ------------------------------------------------------------- catálogo -- */

create or replace function public.conjuros_n(p text)
returns int
language sql immutable
as $$ select case when p ~ '^-?\d{1,6}$' then p::int end $$;

-- La lista de una clase hasta un nivel de conjuro (sin el texto).
create or replace function public.catalogo_conjuros(p_clase text, p_hasta int default 9)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('uuid', uuid, 'nombre', nombre, 'ingles', ingles, 'escuela', escuela,
                                               'nivel', public.conjuros_n(clases ->> p_clase))
                            order by public.conjuros_n(clases ->> p_clase), nombre), '[]'::jsonb)
  from public.conjuros_catalogo
  where clases ? p_clase
    and public.conjuros_n(clases ->> p_clase) between 0 and least(greatest(coalesce(p_hasta, 9), 0), 9);
$$;

create or replace function public.catalogo_conjuro(p_uuid text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('uuid', uuid, 'nombre', nombre, 'ingles', ingles, 'escuela', escuela,
                            'clases', clases, 'dominios', dominios, 'datos', datos, 'texto', texto)
  from public.conjuros_catalogo where uuid = p_uuid;
$$;

/* --------------------------------------------------------------- ayudas -- */

-- La ficha del jugador, bloqueada para cambiarla, si puede tocar sus conjuros.
create or replace function public.conjuros_ficha(p_jugador text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  d jsonb;
begin
  if not exists (select 1 from public.jugadores where id = p_jugador and activo) then
    raise exception 'Jugador no válido';
  end if;
  if public.ficha_secreta(p_jugador) then
    raise exception 'Tu ficha la lleva el máster';
  end if;
  select datos into d from public.fichas where jugador_id = p_jugador and asignada for update;
  if d is null then
    raise exception 'Aún no tienes ficha';
  end if;
  if jsonb_typeof(d #> '{magia,libros}') is distinct from 'object' or d #> '{magia,libros}' = '{}'::jsonb then
    raise exception 'Tu ficha no tiene conjuros por día: que el máster los apunte';
  end if;
  return d;
end;
$$;

-- El libro de un conjuro: el suyo o, si no lo dice, el único que haya.
create or replace function public.conjuros_libro(p_datos jsonb, p_item jsonb)
returns text
language sql immutable
as $$
  select coalesce(p_item ->> 'libro',
                  (select min(k) from jsonb_object_keys(p_datos #> '{magia,libros}') k
                   having count(*) = 1));
$$;

-- Guarda la ficha y, si está vinculada a Foundry, encola el estado de los conjuros.
create or replace function public.conjuros_guardar(p_jugador text, p_datos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.fichas set datos = p_datos, updated_at = now() where jugador_id = p_jugador;
  perform public.foundry_encolar(p_jugador, 'conjuros', jsonb_build_object(
    'libros', p_datos #> '{magia,libros}',
    'conjuros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fid', v ->> 'fid', 'uuid', v ->> 'uuid', 'nombre', v ->> 'nombre',
        'nivel', public.conjuros_n(v ->> 'nivel'), 'libro', public.conjuros_libro(p_datos, v),
        'preparado', coalesce(public.conjuros_n(v ->> 'preparado'), 0),
        'lanzados', coalesce(public.conjuros_n(v ->> 'lanzados'), 0)))
      from jsonb_each(coalesce(p_datos -> 'conjuros', '{}'::jsonb)) e(k, v)
      where jsonb_typeof(v) = 'object' and public.conjuros_libro(p_datos, v) is not null), '[]'::jsonb)), true);
end;
$$;

/* -------------------------------------------------------------- jugador -- */

create or replace function public.preparar_conjuros(p_jugador text, p_libro text, p_lista jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  d        jsonb := public.conjuros_ficha(p_jugador);
  lib      jsonb := d #> array['magia', 'libros', p_libro];
  conj     jsonb := coalesce(d -> 'conjuros', '{}'::jsonb);
  elegidos jsonb := '{}'::jsonb;   -- clave → veces
  cuenta   int[] := array_fill(0, array[10]);
  e        jsonb;
  v        jsonb;
  cat      public.conjuros_catalogo;
  clave    text;
  k        text;
  veces    int;
  nivel    int;
  orden    int;
  hay      int;
begin
  if lib is null then
    raise exception 'Ese libro de conjuros no está en tu ficha';
  end if;
  if lib ->> 'modo' = 'spontaneous' then
    raise exception 'Con este libro no se preparan conjuros: se lanzan sin prepararlos';
  end if;
  if jsonb_typeof(p_lista) is distinct from 'array' or jsonb_array_length(p_lista) > 100 then
    raise exception 'Lista no válida';
  end if;
  select coalesce(max(public.conjuros_n(x ->> 'orden')), 0) into orden from jsonb_each(conj) t(y, x) where jsonb_typeof(x) = 'object';

  for e in select * from jsonb_array_elements(p_lista) loop
    veces := coalesce(public.conjuros_n(e ->> 'veces'), 1);
    if veces < 1 or veces > 20 then
      raise exception 'Veces no válidas';
    end if;
    clave := null;
    if e ? 'clave' then
      clave := e ->> 'clave';
      v := conj -> clave;
      if jsonb_typeof(v) is distinct from 'object' or public.conjuros_libro(d, v) is distinct from p_libro then
        raise exception 'Ese conjuro no está en tu libro';
      end if;
      nivel := public.conjuros_n(v ->> 'nivel');
      if nivel is null then
        raise exception '«%» no tiene nivel', v ->> 'nombre';
      end if;
    elsif e ? 'uuid' then
      select * into cat from public.conjuros_catalogo where uuid = e ->> 'uuid';
      if not found then
        raise exception 'Ese conjuro no está en el catálogo';
      end if;
      nivel := public.conjuros_n(cat.clases ->> (lib ->> 'clase'));
      if nivel is null then
        raise exception '«%» no es de la lista de tu clase', cat.nombre;
      end if;
      -- ¿Ya está en la ficha, en este libro? Entonces es ese.
      select y into clave from jsonb_each(conj) t(y, x)
      where jsonb_typeof(x) = 'object' and x ->> 'uuid' = cat.uuid and public.conjuros_libro(d, x) = p_libro
      limit 1;
      if clave is null then
        clave := 'conjuro-' || left(md5(cat.uuid || '|' || p_libro), 12);
        if not conj ? clave then
          orden := orden + 1;
          conj := conj || jsonb_build_object(clave, jsonb_build_object(
            'nombre', cat.nombre, 'nivel', nivel, 'texto', cat.texto, 'origen', 'catalogo',
            'orden', orden, 'uuid', cat.uuid, 'libro', p_libro));
        end if;
      end if;
    else
      raise exception 'Lista no válida';
    end if;
    if nivel < 0 or nivel > 9 then
      raise exception 'Nivel no válido';
    end if;
    cuenta[nivel + 1] := cuenta[nivel + 1] + veces;
    elegidos := elegidos || jsonb_build_object(clave, coalesce((elegidos ->> clave)::int, 0) + veces);
  end loop;

  for nivel in 0..9 loop
    hay := coalesce(public.conjuros_n(lib -> 'espacios' ->> nivel::text), 0);
    if cuenta[nivel + 1] > hay then
      raise exception 'De nivel % solo puedes preparar %', nivel, hay;
    end if;
  end loop;

  -- Lo elegido, preparado (lo ya lanzado sigue lanzado); lo demás de este libro, sin preparar.
  for k, v in select * from jsonb_each(conj) loop
    continue when jsonb_typeof(v) <> 'object' or public.conjuros_libro(d, v) is distinct from p_libro;
    if elegidos ? k then
      veces := (elegidos ->> k)::int;
      hay := least(coalesce(public.conjuros_n(v ->> 'lanzados'), 0), veces);
      conj := jsonb_set(conj, array[k], (v - 'lanzados') || jsonb_build_object('preparado', veces)
                || case when hay > 0 then jsonb_build_object('lanzados', hay) else '{}'::jsonb end);
    elsif coalesce(public.conjuros_n(v ->> 'preparado'), 0) > 0 or v ? 'lanzados' then
      if lib ->> 'lista' = 'true' then
        conj := conj - k;  -- conoce toda la lista: lo que no prepara no hace falta en la ficha
      else
        conj := jsonb_set(conj, array[k], v - 'preparado' - 'lanzados');
      end if;
    end if;
  end loop;

  perform public.conjuros_guardar(p_jugador, jsonb_set(d, '{conjuros}', conj));
end;
$$;

create or replace function public.lanzar_conjuro(p_jugador text, p_clave text, p_deshacer boolean default false)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  d     jsonb := public.conjuros_ficha(p_jugador);
  v     jsonb := d -> 'conjuros' -> p_clave;
  libro text;
  lib   jsonb;
  modo  text;
  nivel int;
  n     int;
  tope  int;
begin
  if jsonb_typeof(v) is distinct from 'object' then
    raise exception 'Ese conjuro no está en tu ficha';
  end if;
  libro := public.conjuros_libro(d, v);
  lib := d #> array['magia', 'libros', libro];
  if lib is null then
    raise exception '«%» no es de ningún libro de conjuros de tu ficha', v ->> 'nombre';
  end if;
  modo := coalesce(lib ->> 'modo', 'prepared');
  nivel := public.conjuros_n(v ->> 'nivel');
  if nivel is null then
    raise exception '«%» no tiene nivel', v ->> 'nombre';
  end if;
  if nivel = 0 then
    return; -- los de nivel 0, a voluntad
  end if;
  if modo <> 'spontaneous' and coalesce(public.conjuros_n(v ->> 'preparado'), 0) = 0 then
    raise exception '«%» no está preparado', v ->> 'nombre';
  end if;

  if modo = 'prepared' then
    tope := public.conjuros_n(v ->> 'preparado');
    n := coalesce(public.conjuros_n(v ->> 'lanzados'), 0) + case when p_deshacer then -1 else 1 end;
    if n > tope then
      raise exception 'Ya has lanzado todos los «%» que preparaste', v ->> 'nombre';
    end if;
    if n < 0 then
      return;
    end if;
    d := jsonb_set(d, array['conjuros', p_clave], case when n = 0 then v - 'lanzados' else v || jsonb_build_object('lanzados', n) end);
  else
    -- Espontáneos e híbridos (arcanista): gastan un espacio de su nivel.
    tope := coalesce(public.conjuros_n(lib -> 'espacios' ->> nivel::text), 0);
    n := coalesce(public.conjuros_n(lib -> 'gastados' ->> nivel::text), 0) + case when p_deshacer then -1 else 1 end;
    if n > tope then
      raise exception 'No te quedan espacios de nivel %', nivel;
    end if;
    if n < 0 then
      return;
    end if;
    if jsonb_typeof(lib -> 'gastados') is distinct from 'object' then
      lib := lib || '{"gastados": {}}'::jsonb;
    end if;
    lib := jsonb_set(lib, array['gastados', nivel::text], to_jsonb(n));
    d := jsonb_set(d, array['magia', 'libros', libro], lib);
  end if;
  perform public.conjuros_guardar(p_jugador, d);
end;
$$;

create or replace function public.descansar_conjuros(p_jugador text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  d jsonb := public.conjuros_ficha(p_jugador);
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(coalesce(d -> 'conjuros', '{}'::jsonb)) loop
    if jsonb_typeof(v) = 'object' and v ? 'lanzados' then
      d := jsonb_set(d, array['conjuros', k], v - 'lanzados');
    end if;
  end loop;
  for k, v in select * from jsonb_each(d #> '{magia,libros}') loop
    if jsonb_typeof(v) = 'object' and v ? 'gastados' then
      d := jsonb_set(d, array['magia', 'libros', k], v - 'gastados');
    end if;
  end loop;
  d := jsonb_set(d, '{magia,descanso_at}', to_jsonb(now()));
  perform public.conjuros_guardar(p_jugador, d);
end;
$$;

revoke execute on function public.conjuros_ficha(text) from public, anon, authenticated;
revoke execute on function public.conjuros_guardar(text, jsonb) from public, anon, authenticated;
revoke execute on function public.catalogo_conjuros(text, int) from public;
revoke execute on function public.catalogo_conjuro(text) from public;
revoke execute on function public.preparar_conjuros(text, text, jsonb) from public;
revoke execute on function public.lanzar_conjuro(text, text, boolean) from public;
revoke execute on function public.descansar_conjuros(text) from public;
grant execute on function public.catalogo_conjuros(text, int) to anon, authenticated;
grant execute on function public.catalogo_conjuro(text) to anon, authenticated;
grant execute on function public.preparar_conjuros(text, text, jsonb) to anon, authenticated;
grant execute on function public.lanzar_conjuro(text, text, boolean) to anon, authenticated;
grant execute on function public.descansar_conjuros(text) to anon, authenticated;
