-- =============================================================================
-- La Hermandad del Alba · el tablón de Foundry (módulo «HDA - Tablón de misiones»)
--
--   · En Foundry, el máster lleva los encargos en el módulo hda-tablon-misiones
--     (un ajuste del mundo con la lista). El módulo hermandad-sync los sube
--     (foundry_misiones) y aquí se clavan en el tablón de la app.
--   · Cada encargo se reconoce por su código (o, sin código, por su título):
--     `misiones.foundry_ref`. Los que vienen de Foundry se editan allí.
--   · Estados: Disponible → abierta, En curso → en_curso, Completada → cumplida,
--     Fallida → fallida. En el tablón de la app se ven los disponibles y los en
--     curso (con quién va); los demás, y los que desaparecen de Foundry, se
--     descuelgan (visible = false), sin borrar quién se apuntó.
--   · `misiones.detalles`: lo demás del encargo (código, tipo, solicitante,
--     ubicación, riesgo, grupo, observaciones, restricciones, fecha, oficial).
--
-- Va después de 20261214000000_cofres.sql. Idempotente.
-- =============================================================================

alter table public.misiones add column if not exists foundry_ref text check (char_length(foundry_ref) <= 160);
alter table public.misiones add column if not exists detalles jsonb not null default '{}';
create unique index if not exists misiones_foundry_ref on public.misiones (campana_id, foundry_ref) where foundry_ref is not null;

create or replace function public.foundry_misiones(p_clave text, p_misiones jsonb)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.foundry_campana(p_clave);
  m     jsonb;
  i     int := 0;
  ref   text;
  refs  text[] := '{}';
  est   text;
  vis   boolean;
  det   jsonb;
  t     text;
begin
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

-- El tablón del jugador, con los detalles.
create or replace function public.get_tablero(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'titulo', m.titulo, 'descripcion', m.descripcion, 'recompensa', m.recompensa,
      'nivel', m.nivel, 'plazas', m.plazas, 'estado', m.estado, 'created_at', m.created_at,
      'detalles', m.detalles,
      'apuntados', coalesce((
        select jsonb_agg(jsonb_build_object('id', a.jugador_id, 'nombre', public.nombre_pj(a.jugador_id)) order by a.created_at)
        from public.misiones_apuntados a where a.mision_id = m.id
      ), '[]'::jsonb)
    ) order by (m.estado <> 'abierta'), m.orden, m.id desc)
    from public.misiones m
    where m.campana_id = camp and m.visible
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.foundry_misiones(text, jsonb) from public;
grant execute on function public.foundry_misiones(text, jsonb) to anon, authenticated;
