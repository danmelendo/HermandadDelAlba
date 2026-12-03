-- =============================================================================
-- La Hermandad del Alba · objetos de la app que llegan a Foundry como es debido
--
--   · Recompensas del máster (crónica e hilos): un objeto puede venir del
--     catálogo del Manual básico con su nombre inglés (`ingles`), igual que en
--     el petate, para que el módulo de Foundry lo copie del compendio con sus
--     estadísticas. aplicar_efectos lo guarda en inventario.ingles.
--   · Objetos que nunca llegaron a Foundry (se dieron antes de vincular el
--     personaje, o su entrada de la cola se perdió): foundry_pendientes los
--     vuelve a poner en la cola antes de dar la lista al módulo. No se
--     reintenta lo que ya falló (eso se ve en la cola con su error).
--
-- Va después de 20261223000000_musica_url.sql. Idempotente.
-- Redefine aplicar_efectos (de 20261208000000_hilos.sql) y foundry_pendientes
-- (de 20261202000000_cronica_tablon_foundry.sql).
-- =============================================================================

create or replace function public.aplicar_efectos(p_partes text[], p_efectos jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  e       jsonb;
  o       jsonb;
  t       jsonb;
  quien   text;
  delta   numeric;
  saldo   numeric;
  inv     public.inventario;
  cant    int;
  recibe  jsonb;
  resumen jsonb := '[]'::jsonb;
begin
  for e in select * from jsonb_array_elements(coalesce(p_efectos, '[]'::jsonb)) loop
    quien := e ->> 'jugador';
    if quien is null or not quien = any (p_partes) then
      raise exception 'Los efectos son solo para quien participa en el hilo';
    end if;
    recibe := '[]'::jsonb;

    delta := coalesce((e ->> 'oro')::numeric, 0);
    if delta <> 0 then
      select oro into saldo from public.jugadores where id = quien for update;
      if saldo + delta < 0 then
        raise exception 'A % no le llega el oro: tiene % po', public.nombre_pj(quien), saldo;
      end if;
      update public.jugadores set oro = oro + delta where id = quien;
    end if;

    for o in select * from jsonb_array_elements(coalesce(e -> 'objetos', '[]'::jsonb)) loop
      continue when btrim(coalesce(o ->> 'item', '')) = '';
      cant := greatest(coalesce((o ->> 'cantidad')::int, 1), 1);
      insert into public.inventario (jugador_id, item, cantidad, notas, visible, ingles)
      values (quien, left(btrim(o ->> 'item'), 200), cant, nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''), true,
              nullif(left(btrim(coalesce(o ->> 'ingles', '')), 120), ''));
      recibe := recibe || jsonb_build_array(jsonb_build_object('item', btrim(o ->> 'item'), 'cantidad', cant));
    end loop;

    for t in select * from jsonb_array_elements(coalesce(e -> 'traspasos', '[]'::jsonb)) loop
      select * into inv from public.inventario where id = (t ->> 'inventario_id')::bigint for update;
      if not found or inv.jugador_id = quien or not inv.jugador_id = any (p_partes) then
        raise exception 'Ese objeto no es de otro participante';
      end if;
      cant := greatest(coalesce((t ->> 'cantidad')::int, 1), 1);
      if cant > inv.cantidad then
        raise exception 'Solo hay % de %', inv.cantidad, inv.item;
      end if;
      if cant = inv.cantidad then
        delete from public.inventario where id = inv.id;
      else
        update public.inventario set cantidad = cantidad - cant where id = inv.id;
      end if;
      insert into public.inventario (jugador_id, item, cantidad, notas, visible, ingles)
      values (quien, inv.item, cant, inv.notas, true, inv.ingles);
      recibe := recibe || jsonb_build_array(jsonb_build_object('item', inv.item, 'cantidad', cant, 'de', public.nombre_pj(inv.jugador_id)));
    end loop;

    if delta <> 0 or jsonb_array_length(recibe) > 0 then
      resumen := resumen || jsonb_build_array(jsonb_build_object(
        'jugador', quien, 'nombre', public.nombre_pj(quien), 'oro', nullif(delta, 0), 'recibe', recibe));
    end if;
  end loop;
  return resumen;
end;
$$;

create or replace function public.foundry_pendientes(p_clave text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
begin
  -- Lo que está en el petate de la app y nunca llegó a Foundry: a la cola.
  insert into public.foundry_cola (jugador_id, actor_id, op, datos)
  select i.jugador_id, a.actor_id, 'crear_objeto',
         jsonb_build_object('inventario_id', i.id, 'item', i.item, 'cantidad', i.cantidad, 'notas', i.notas, 'ingles', i.ingles)
  from public.inventario i
  join public.jugadores j on j.id = i.jugador_id and j.campana_id = camp and j.activo
  join lateral (select f.actor_id from public.foundry_actores f where f.jugador_id = i.jugador_id limit 1) a on true
  where i.visible and i.foundry_item_id is null
    and not exists (select 1 from public.foundry_cola q
                    where q.op = 'crear_objeto' and q.datos ->> 'inventario_id' = i.id::text)
  order by i.id;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'actor', c.actor_id, 'op', c.op, 'datos', c.datos) order by c.id)
    from public.foundry_cola c
    join public.jugadores j on j.id = c.jugador_id and j.campana_id = camp
    where c.aplicada_at is null and c.error is null
  ), '[]'::jsonb);
end;
$$;
