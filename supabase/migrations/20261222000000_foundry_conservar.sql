-- =============================================================================
-- La Hermandad del Alba · lo que sube Foundry no borra lo que ya está bien
--
--   El módulo viejo (hasta 1.2.0) sube los rasgos raciales vacíos (pf1 no los da
--   como objetos) y corta las descripciones a 400 caracteres con «…». Hasta que
--   se actualice el módulo de Foundry, foundry_subir conserva:
--     · los rasgos raciales que ya hay, si los que llegan están vacíos;
--     · el texto entero de un rasgo, dote o conjuro si llega cortado (400
--       caracteres con «…») y el que ya había estaba entero.
--
-- Va después de 20261221000000_imagenes.sql. Idempotente.
-- Redefine foundry_subir (de 20261206000000_contenedores.sql) con un solo cambio:
-- datos = fusionar_ficha_foundry(viejo, nuevo) en vez de viejo || nuevo.
-- =============================================================================

create or replace function public.fusionar_ficha_foundry(viejo jsonb, nuevo jsonb)
returns jsonb
language plpgsql immutable set search_path = public
as $f$
declare
  r      jsonb := coalesce(viejo, '{}') || coalesce(nuevo, '{}');
  lista  text;
  k      text;
  item   jsonb;
  antes  text;
  ahora  text;
begin
  if coalesce(nuevo -> 'raciales', '{}') = '{}' and jsonb_typeof(viejo -> 'raciales') = 'object' and viejo -> 'raciales' <> '{}' then
    r := jsonb_set(r, '{raciales}', viejo -> 'raciales');
  end if;
  foreach lista in array array['raciales', 'rasgos', 'dotes', 'conjuros'] loop
    continue when jsonb_typeof(r -> lista) <> 'object' or jsonb_typeof(viejo -> lista) <> 'object';
    for k, item in select * from jsonb_each(r -> lista) loop
      ahora := item ->> 'texto';
      antes := viejo -> lista -> k ->> 'texto';
      -- El corte del módulo viejo: 399 caracteres y «…» (400 justos). No se compara
      -- el principio: el módulo viejo deja los metros «(9 m)» que el nuevo quita.
      if char_length(ahora) = 400 and ahora like '%…' and antes is not null and antes not like '%…' then
        r := jsonb_set(r, array[lista, k, 'texto'], to_jsonb(antes));
      end if;
    end loop;
  end loop;
  return r;
end;
$f$;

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
    set datos = public.fusionar_ficha_foundry(public.fichas.datos, excluded.datos),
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
