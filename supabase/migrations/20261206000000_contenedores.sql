-- =============================================================================
-- La Hermandad del Alba · objetos dentro de otros (la mochila y lo que lleva)
--
--   · `inventario.dentro_de`: el objeto que lo contiene. Si se quita el
--     contenedor, lo de dentro se queda suelto (set null).
--   · get_mi_equipo(): como get_mi_petate (que es de Roleros y no se toca),
--     más `dentro_de`. Lo oculto no sale, y lo que está dentro de algo oculto
--     sale suelto.
--   · Lo que viene de Foundry trae `dentro` (el id del contenedor en Foundry):
--     importar_foundry y foundry_subir lo enlazan.
--
-- Va después de 20261205000000_dados.sql. Idempotente.
-- =============================================================================

alter table public.inventario add column if not exists dentro_de bigint references public.inventario (id) on delete set null;
create index if not exists inventario_dentro_de on public.inventario (dentro_de);

do $$
begin
  alter table public.inventario add constraint inventario_no_dentro_de_si check (dentro_de is distinct from id);
exception when duplicate_object then null;
end $$;

create or replace function public.get_mi_equipo(p_jugador text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'oro', j.oro,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'item', i.item, 'cantidad', i.cantidad, 'notas', i.notas,
        'dentro_de', case when exists (select 1 from public.inventario c where c.id = i.dentro_de and c.visible) then i.dentro_de end
      ) order by i.item)
      from public.inventario i
      where i.jugador_id = j.id and i.visible
    ), '[]'::jsonb)
  )
  from public.jugadores j
  where j.id = p_jugador and j.activo;
$$;

-- Enlaza los objetos de Foundry con su contenedor (por el id de Foundry).
create or replace function public.enlazar_contenedores(p_jugador text, p_objetos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.inventario c set dentro_de = p.id
  from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) o
  join public.inventario p on p.jugador_id = p_jugador and p.foundry_item_id = o ->> 'dentro'
  where c.jugador_id = p_jugador and c.foundry_item_id = o ->> 'id'
    and coalesce(o ->> 'dentro', '') <> '' and c.dentro_de is distinct from p.id;

  -- Lo que en Foundry ya no está dentro de nada, suelto.
  update public.inventario c set dentro_de = null
  from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) o
  where c.jugador_id = p_jugador and c.foundry_item_id = o ->> 'id'
    and coalesce(o ->> 'dentro', '') = '' and c.dentro_de is not null;
end;
$$;

create or replace function public.importar_foundry(p_jugador text, p_ficha jsonb, p_oro numeric, p_objetos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  o jsonb;
begin
  perform public.campana_asincrona(p_jugador);
  if exists (select 1 from public.foundry_actores where jugador_id = p_jugador) then
    raise exception 'Tu ficha ya se sincroniza sola con Foundry';
  end if;
  -- Con ficha secreta (Roleros) la ficha la lleva el máster: el jugador no la sustituye.
  if public.ficha_secreta(p_jugador) then
    raise exception 'Tu ficha la lleva el máster';
  end if;
  if jsonb_typeof(p_ficha) <> 'object' or pg_column_size(p_ficha) > 300000 then
    raise exception 'Ficha no válida';
  end if;
  if jsonb_typeof(coalesce(p_objetos, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_objetos, '[]'::jsonb)) > 500 then
    raise exception 'Objetos no válidos';
  end if;
  if p_oro is not null and p_oro not between 0 and 100000000 then
    raise exception 'Oro no válido';
  end if;

  perform set_config('roleros.desde_foundry', 'si', true);

  insert into public.fichas (jugador_id, datos, asignada, foundry_at)
  values (p_jugador, p_ficha, true, now())
  on conflict (jugador_id) do update
    set datos = public.fichas.datos || excluded.datos, asignada = true, foundry_at = now(), updated_at = now();

  if p_oro is not null then
    update public.jugadores set oro = p_oro where id = p_jugador;
  end if;

  -- p_objetos null: el equipo no se toca (solo la ficha y, si viene, el oro).
  if p_objetos is null then
    return;
  end if;
  delete from public.inventario where jugador_id = p_jugador and foundry_item_id is not null;
  for o in select * from jsonb_array_elements(p_objetos) loop
    continue when btrim(coalesce(o ->> 'item', '')) = '';
    insert into public.inventario (jugador_id, item, cantidad, notas, visible, foundry_item_id)
    values (p_jugador, left(btrim(o ->> 'item'), 200), greatest(coalesce((o ->> 'cantidad')::int, 1), 1),
            nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''), true,
            coalesce(nullif(o ->> 'id', ''), 'json-' || gen_random_uuid()::text));
  end loop;
  perform public.enlazar_contenedores(p_jugador, p_objetos);
end;
$$;

create or replace function public.foundry_subir(
  p_clave text, p_actor text, p_nombre text, p_ficha jsonb, p_oro numeric, p_objetos jsonb
)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
  jug  text;
  asin boolean;
  o    jsonb;
  ids  text[] := '{}';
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

  insert into public.foundry_actores (actor_id, campana_id, nombre, visto_at)
  values (p_actor, camp, left(coalesce(nullif(btrim(p_nombre), ''), '¿?'), 80), now())
  on conflict (actor_id) do update set campana_id = excluded.campana_id, nombre = excluded.nombre, visto_at = now()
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
    set datos = public.fichas.datos || excluded.datos,
        asignada = public.fichas.asignada or coalesce(asin, false),
        foundry_at = now(), updated_at = now();

  if p_oro is not null and p_oro between 0 and 100000000 then
    update public.jugadores set oro = p_oro where id = jug and oro is distinct from p_oro;
  end if;

  for o in select * from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) loop
    continue when coalesce(o ->> 'id', '') = '' or btrim(coalesce(o ->> 'item', '')) = '';
    ids := ids || (o ->> 'id');
    update public.inventario set
      item = left(btrim(o ->> 'item'), 200),
      cantidad = greatest(coalesce((o ->> 'cantidad')::int, 1), 1),
      notas = nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), '')
    where jugador_id = jug and foundry_item_id = o ->> 'id';
    if not found then
      insert into public.inventario (jugador_id, item, cantidad, notas, visible, foundry_item_id)
      values (jug, left(btrim(o ->> 'item'), 200), greatest(coalesce((o ->> 'cantidad')::int, 1), 1),
              nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''), true, o ->> 'id');
    end if;
  end loop;
  delete from public.inventario where jugador_id = jug and foundry_item_id is not null and not foundry_item_id = any (ids);
  perform public.enlazar_contenedores(jug, p_objetos);

  return 'ok';
end;
$$;

revoke execute on function public.get_mi_equipo(text) from public;
revoke execute on function public.enlazar_contenedores(text, jsonb) from public, anon, authenticated;
grant execute on function public.get_mi_equipo(text) to anon, authenticated;
