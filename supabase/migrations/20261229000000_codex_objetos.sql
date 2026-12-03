-- =============================================================================
-- La Hermandad del Alba · documentos del Codex como objetos, y secretos
--
--   · Dar un documento del Codex desde la app (recompensa de un hilo o petate
--     del despacho): el objeto lleva inventario.codex_id y la cola de Foundry
--     lo manda (`codex`); el módulo (1.4.0) lo crea como lo crea el Codex, con
--     su journalId, así que también se lee desde el inventario de Foundry.
--   · Un traspaso entre jugadores conserva codex_id (e ingles).
--   · Secretos: las páginas pueden traer `html_master` (con los bloques secretos
--     de Foundry) además de `html` (sin ellos). get_codex no se lo da al jugador
--     ni sus imágenes.
--
-- Va después de 20261228000000_codex.sql. Idempotente.
-- Redefine inventario_a_foundry (de 20261211000000_foundry_objetos.sql),
-- foundry_pendientes y aplicar_efectos (de 20261224000000_objetos_a_foundry.sql),
-- y get_codex y codex_recursos_de (de 20261228000000_codex.sql).
-- =============================================================================

create or replace function public.inventario_a_foundry()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.foundry_cola
    where op = 'crear_objeto' and aplicada_at is null and (datos ->> 'inventario_id')::bigint = old.id;
    if old.foundry_item_id is not null then
      perform public.foundry_encolar(old.jugador_id, 'borrar_objeto', jsonb_build_object('foundry_item_id', old.foundry_item_id));
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.visible and new.foundry_item_id is null then
      perform public.foundry_encolar(new.jugador_id, 'crear_objeto',
        jsonb_build_object('inventario_id', new.id, 'item', new.item, 'cantidad', new.cantidad, 'notas', new.notas, 'ingles', new.ingles, 'codex', new.codex_id));
    end if;
    return new;
  end if;

  -- UPDATE
  if public.desde_foundry() then
    return new;
  end if;

  -- Cambia de dueño, o se oculta: fuera del actor que lo tenía.
  if new.foundry_item_id is not null and (new.jugador_id <> old.jugador_id or not new.visible) then
    perform public.foundry_encolar(old.jugador_id, 'borrar_objeto', jsonb_build_object('foundry_item_id', new.foundry_item_id));
    new.foundry_item_id := null;
  elsif new.foundry_item_id is not null and (new.item is distinct from old.item or new.cantidad is distinct from old.cantidad) then
    delete from public.foundry_cola
    where op = 'cambiar_objeto' and aplicada_at is null and datos ->> 'foundry_item_id' = new.foundry_item_id;
    perform public.foundry_encolar(new.jugador_id, 'cambiar_objeto',
      jsonb_build_object('foundry_item_id', new.foundry_item_id, 'item', new.item, 'cantidad', new.cantidad));
    return new;
  end if;

  if new.foundry_item_id is null then
    delete from public.foundry_cola
    where op = 'crear_objeto' and aplicada_at is null and (datos ->> 'inventario_id')::bigint = new.id;
    if new.visible then
      perform public.foundry_encolar(new.jugador_id, 'crear_objeto',
        jsonb_build_object('inventario_id', new.id, 'item', new.item, 'cantidad', new.cantidad, 'notas', new.notas, 'ingles', new.ingles, 'codex', new.codex_id));
    end if;
  end if;
  return new;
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
         jsonb_build_object('inventario_id', i.id, 'item', i.item, 'cantidad', i.cantidad, 'notas', i.notas, 'ingles', i.ingles, 'codex', i.codex_id)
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
  cdx     text;
  nom     text;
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
      -- Un documento del Codex: tiene que ser de la campaña; si no trae nombre, el del documento.
      cdx := null;
      nom := btrim(coalesce(o ->> 'item', ''));
      if coalesce(o ->> 'codex', '') <> '' then
        select d.id, coalesce(nullif(nom, ''), d.titulo) into cdx, nom
        from public.codex_documentos d join public.jugadores j on j.id = quien and j.campana_id = d.campana_id
        where d.id = o ->> 'codex';
        if cdx is null then
          raise exception 'Ese documento del Codex no existe';
        end if;
      end if;
      continue when nom = '';
      cant := greatest(coalesce((o ->> 'cantidad')::int, 1), 1);
      insert into public.inventario (jugador_id, item, cantidad, notas, visible, ingles, codex_id)
      values (quien, left(nom, 200), cant, nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''), true,
              nullif(left(btrim(coalesce(o ->> 'ingles', '')), 120), ''), cdx);
      recibe := recibe || jsonb_build_array(jsonb_build_object('item', nom, 'cantidad', cant));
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
      insert into public.inventario (jugador_id, item, cantidad, notas, visible, ingles, codex_id)
      values (quien, inv.item, cant, inv.notas, true, inv.ingles, inv.codex_id);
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

/* Las imágenes que usan unas páginas (y las portadas): ruta → {url, ancho, alto}. */
drop function if exists public.codex_recursos_de(public.codex_documentos);
create or replace function public.codex_recursos_de(d public.codex_documentos, p_paginas jsonb)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(r.ruta, jsonb_build_object('url', r.url, 'ancho', r.ancho, 'alto', r.alto)), '{}'::jsonb)
  from public.codex_recursos r
  where r.campana_id = d.campana_id
    and (r.ruta in (d.portada, d.escena, d.contraportada, d.plantilla) or strpos(p_paginas::text, r.ruta) > 0);
$$;
revoke execute on function public.codex_recursos_de(public.codex_documentos, jsonb) from public, anon, authenticated;

create or replace function public.get_codex(p_jugador text, p_id text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  d    public.codex_documentos;
  pags jsonb;
begin
  select * into d from public.codex_documentos where id = p_id and campana_id = camp;
  if not found or not public.codex_puede_leer(p_jugador, d) then
    raise exception 'Ese documento no lo tienes';
  end if;
  -- Sin los secretos del máster.
  select coalesce(jsonb_agg(p - 'html_master' order by o), '[]'::jsonb) into pags
  from jsonb_array_elements(d.paginas) with ordinality x(p, o);
  return jsonb_build_object(
    'id', d.id, 'titulo', d.titulo, 'categoria', d.categoria, 'carpeta', to_jsonb(d.carpeta), 'resumen', d.resumen,
    'propietario', d.propietario, 'etiquetas', to_jsonb(d.etiquetas), 'portada', d.portada, 'escena', d.escena,
    'contraportada', d.contraportada, 'plantilla', d.plantilla, 'area', d.area, 'areas_libro', d.areas_libro,
    'paginas', pags, 'recursos', public.codex_recursos_de(d, pags)
  );
end;
$$;

create or replace function public.get_codex_master(p_id text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  d public.codex_documentos;
begin
  select * into d from public.codex_documentos where id = p_id;
  if not found or not public.es_master_de(d.campana_id) then
    raise exception 'Documento desconocido';
  end if;
  return to_jsonb(d) || jsonb_build_object('recursos', public.codex_recursos_de(d, d.paginas));
end;
$$;
