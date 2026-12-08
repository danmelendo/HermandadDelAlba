-- =============================================================================
-- La Hermandad del Alba · objetos propios (de la casa): descripción y bonos
--
--   · `inventario.descripcion`: qué es el objeto, con el formato de Discord. La
--     escribe el máster en el equipo del despacho; el jugador la lee en el suyo.
--   · `inventario.bonos`: [{ "a": "car", "tipo": "mejora", "valor": 1 }]
--     (src/lib/bonos.ts): «+1 de mejora a Carisma». La app no los suma a la
--     ficha: el módulo de Foundry (1.5.0) los pone en el objeto como «cambios»
--     de pf1 (con el objeto equipado, Foundry los suma) y la ficha vuelve con los
--     totales. Sin Foundry, el máster los suma a mano en la ficha.
--   · `foundry_propios(clave)`: lo que el módulo tiene que dejar puesto en los
--     objetos de los personajes vinculados. No va por la cola: el módulo compara
--     en cada vuelta lo de aquí con lo que lleva cada objeto (y lo que la app
--     quitó, lo quita), así que no se pierde si el módulo estaba viejo o apagado.
--   · foundry_subir no toca ninguna de las dos columnas (solo nombre, cantidad,
--     notas y codex), así que resisten a la sincronización. `importar_foundry`
--     las conserva por foundry_item_id. `get_mi_equipo` las da al jugador.
--
-- Va después de 20270111000000_informes_mision.sql. Idempotente.
-- =============================================================================

alter table public.inventario add column if not exists descripcion text check (char_length(descripcion) <= 4000);
alter table public.inventario add column if not exists bonos jsonb not null default '[]'::jsonb;
do $$ begin
  alter table public.inventario add constraint inventario_bonos_lista
    check (jsonb_typeof(bonos) = 'array' and jsonb_array_length(bonos) <= 12);
exception when duplicate_object then null;
end $$;

-- ------------------------------------------------- el equipo del jugador ----
create or replace function public.get_mi_equipo(p_jugador text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'oro', j.oro,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'item', i.item, 'cantidad', i.cantidad, 'notas', i.notas,
        'dentro_de', case when exists (select 1 from public.inventario c where c.id = i.dentro_de and c.visible) then i.dentro_de end,
        'descripcion', i.descripcion, 'bonos', i.bonos
      ) order by i.item)
      from public.inventario i
      where i.jugador_id = j.id and i.visible
    ), '[]'::jsonb)
  )
  from public.jugadores j
  where j.id = p_jugador and j.activo;
$$;

-- ------------------------------------------- lo que Foundry debe llevar ----
-- actores: los personajes vinculados de la campaña (en sus objetos, el módulo
-- quita lo que puso y ya no está aquí); objetos: los que llevan algo propio.
create or replace function public.foundry_propios(p_clave text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
begin
  return jsonb_build_object(
    'actores', coalesce((
      select jsonb_agg(a.actor_id order by a.actor_id)
      from public.foundry_actores a
      join public.jugadores j on j.id = a.jugador_id and j.campana_id = camp
    ), '[]'::jsonb),
    'objetos', coalesce((
      select jsonb_agg(jsonb_build_object('actor', a.actor_id, 'id', i.foundry_item_id, 'descripcion', i.descripcion, 'bonos', i.bonos) order by i.id)
      from public.inventario i
      join public.jugadores j on j.id = i.jugador_id and j.campana_id = camp
      join public.foundry_actores a on a.jugador_id = i.jugador_id
      where i.visible and i.foundry_item_id is not null
        and (nullif(btrim(coalesce(i.descripcion, '')), '') is not null or i.bonos <> '[]'::jsonb)
    ), '[]'::jsonb)
  );
end;
$$;

-- ------------------------------------- importar el JSON de Foundry (jugador) --
-- Igual que en 20261206000000_contenedores.sql, pero lo propio de cada objeto
-- (descripción y bonos) se conserva si vuelve con el mismo id de Foundry.
create or replace function public.importar_foundry(p_jugador text, p_ficha jsonb, p_oro numeric, p_objetos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  o jsonb;
  previos jsonb;
  fid text;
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
  select coalesce(jsonb_object_agg(foundry_item_id, jsonb_build_object('descripcion', descripcion, 'bonos', bonos)), '{}'::jsonb)
    into previos
  from public.inventario
  where jugador_id = p_jugador and foundry_item_id is not null
    and (descripcion is not null or bonos <> '[]'::jsonb);
  delete from public.inventario where jugador_id = p_jugador and foundry_item_id is not null;
  for o in select * from jsonb_array_elements(p_objetos) loop
    continue when btrim(coalesce(o ->> 'item', '')) = '';
    fid := coalesce(nullif(o ->> 'id', ''), 'json-' || gen_random_uuid()::text);
    insert into public.inventario (jugador_id, item, cantidad, notas, visible, foundry_item_id, descripcion, bonos)
    values (p_jugador, left(btrim(o ->> 'item'), 200), greatest(coalesce((o ->> 'cantidad')::int, 1), 1),
            nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''), true, fid,
            previos -> fid ->> 'descripcion', coalesce(previos -> fid -> 'bonos', '[]'::jsonb));
  end loop;
  perform public.enlazar_contenedores(p_jugador, p_objetos);
end;
$$;

revoke execute on function public.get_mi_equipo(text) from public;
revoke execute on function public.foundry_propios(text) from public;
grant execute on function public.get_mi_equipo(text) to anon, authenticated;
grant execute on function public.foundry_propios(text) to anon, authenticated;
