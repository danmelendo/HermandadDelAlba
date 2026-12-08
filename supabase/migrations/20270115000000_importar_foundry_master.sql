-- =============================================================================
-- Traer la ficha de Foundry también desde el despacho.
--
-- Hasta ahora solo podía el jugador, desde su ficha principal: para empezar una
-- ficha con lo de Foundry, el máster la creaba en blanco y el jugador la traía.
-- Ahora el máster la trae a cualquier ficha de su campaña: nueva, guardada o de
-- PNJ.
--   · importar_foundry_guardar (interna): lo que se guarda, común a los dos
--     (la ficha encima de la que hay, el oro y los objetos de Foundry).
--   · importar_foundry (jugador): como antes (objetos_propios), y si la ficha
--     no cabe lo dice, en vez de «Ficha no válida».
--   · importar_foundry_master (máster de la campaña): no marca la ficha como
--     asignada (lo decide él) y vale con ficha secreta y en fichas guardadas.
-- Las dos rechazan las fichas vinculadas al módulo: allí manda Foundry.
-- =============================================================================

create or replace function public.importar_foundry_guardar(p_jugador text, p_ficha jsonb, p_oro numeric, p_objetos jsonb, p_asignar boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  o jsonb;
  previos jsonb;
  fid text;
begin
  if jsonb_typeof(p_ficha) is distinct from 'object' then
    raise exception 'Ficha no válida';
  end if;
  if pg_column_size(p_ficha) > 300000 then
    raise exception 'La ficha es demasiado grande (% KB; caben 300)', pg_column_size(p_ficha) / 1000;
  end if;
  if jsonb_typeof(coalesce(p_objetos, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_objetos, '[]'::jsonb)) > 500 then
    raise exception 'Objetos no válidos';
  end if;
  if p_oro is not null and p_oro not between 0 and 100000000 then
    raise exception 'Oro no válido';
  end if;

  perform set_config('roleros.desde_foundry', 'si', true);

  insert into public.fichas (jugador_id, datos, asignada, foundry_at)
  values (p_jugador, p_ficha, p_asignar, now())
  on conflict (jugador_id) do update
    set datos = public.fichas.datos || excluded.datos,
        asignada = public.fichas.asignada or p_asignar,
        foundry_at = now(), updated_at = now();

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

-- El jugador, en su ficha principal (la importada queda asignada: es la suya).
create or replace function public.importar_foundry(p_jugador text, p_ficha jsonb, p_oro numeric, p_objetos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.campana_asincrona(p_jugador);
  if exists (select 1 from public.foundry_actores where jugador_id = p_jugador) then
    raise exception 'Tu ficha ya se sincroniza sola con Foundry';
  end if;
  -- Con ficha secreta (Roleros) la ficha la lleva el máster: el jugador no la sustituye.
  if public.ficha_secreta(p_jugador) then
    raise exception 'Tu ficha la lleva el máster';
  end if;
  perform public.importar_foundry_guardar(p_jugador, p_ficha, p_oro, p_objetos, true);
end;
$$;

-- El máster, en cualquier ficha de su campaña.
create or replace function public.importar_foundry_master(p_jugador text, p_ficha jsonb, p_oro numeric, p_objetos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text;
begin
  select campana_id into camp from public.jugadores where id = p_jugador;
  if camp is null then
    raise exception 'No existe esa ficha';
  end if;
  if not public.es_master_de(camp) then
    raise exception 'Solo el máster de la campaña';
  end if;
  if exists (select 1 from public.foundry_actores where jugador_id = p_jugador) then
    raise exception 'Esta ficha ya se sincroniza sola con Foundry: los cambios, allí';
  end if;
  perform public.importar_foundry_guardar(p_jugador, p_ficha, p_oro, p_objetos, false);
end;
$$;

revoke execute on function public.importar_foundry_guardar(text, jsonb, numeric, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.importar_foundry_master(text, jsonb, numeric, jsonb) from public, anon;
grant execute on function public.importar_foundry_master(text, jsonb, numeric, jsonb) to authenticated;
