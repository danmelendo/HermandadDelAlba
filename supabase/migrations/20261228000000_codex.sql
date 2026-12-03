-- =============================================================================
-- La Hermandad del Alba · Codex HDA en la app (biblioteca de documentos)
--
--   Foundry manda: el módulo «HDA · Codex» (sistema-informacion-biblioteca)
--   guarda los documentos en diarios de Foundry; hermandad-sync los copia aquí
--   (y sus imágenes, en WebP, al bucket público «codex») cada vez que cambian.
--   La app no los edita: es el catálogo y el lector.
--
--   · codex_documentos: un documento (el id es el del diario de Foundry). Las
--     imágenes van como rutas de Foundry (CodexHDA/…); codex_recursos las
--     traduce a la URL del bucket.
--   · codex_lectores: lectura que da el máster en la app (una casilla por jugador).
--   · lectores_foundry: los jugadores cuyos personajes pueden ver el diario en
--     Foundry (permiso Observador o más).
--   · inventario.codex_id: el objeto del petate que es ese documento (el objeto
--     de Foundry con el journalId del Codex). Tenerlo deja leerlo.
--   El jugador solo lee por RPC (get_mis_codex, get_codex) lo que puede leer.
--
-- Va después de 20261227000000_habilidades_propias.sql. Idempotente.
-- Redefine foundry_subir (de 20261222000000_foundry_conservar.sql): guarda codex_id.
-- =============================================================================

create table if not exists public.codex_documentos (
  id               text primary key check (id ~ '^[A-Za-z0-9]{1,40}$'),
  campana_id       text not null references public.campanas(id) on delete cascade,
  titulo           text not null check (char_length(titulo) between 1 and 200),
  categoria        text not null check (categoria in ('book', 'letter', 'scroll', 'map', 'note')),
  carpeta          text[] not null default '{}',
  resumen          text,
  propietario      text,
  etiquetas        text[] not null default '{}',
  portada          text,
  escena           text,
  contraportada    text,
  plantilla        text,
  area             jsonb,
  areas_libro      jsonb,
  paginas          jsonb not null default '[]' check (jsonb_typeof(paginas) = 'array'),
  solo_inventario  boolean not null default false,
  lectores_foundry text[] not null default '{}',
  foundry_at       timestamptz not null default now()
);
create index if not exists codex_documentos_campana on public.codex_documentos (campana_id);

create table if not exists public.codex_recursos (
  campana_id text not null references public.campanas(id) on delete cascade,
  ruta       text not null check (char_length(ruta) between 1 and 500),
  url        text not null,
  etag       text,
  ancho      int,
  alto       int,
  updated_at timestamptz not null default now(),
  primary key (campana_id, ruta)
);

create table if not exists public.codex_lectores (
  documento_id text not null references public.codex_documentos(id) on delete cascade,
  jugador_id   text not null references public.jugadores(id) on delete cascade,
  primary key (documento_id, jugador_id)
);

alter table public.inventario add column if not exists codex_id text check (char_length(codex_id) <= 40);

alter table public.codex_documentos enable row level security;
alter table public.codex_recursos enable row level security;
alter table public.codex_lectores enable row level security;

drop policy if exists "master de campana" on public.codex_documentos;
create policy "master de campana" on public.codex_documentos for all to authenticated
  using (public.es_master_de(campana_id)) with check (public.es_master_de(campana_id));
drop policy if exists "master de campana" on public.codex_recursos;
create policy "master de campana" on public.codex_recursos for all to authenticated
  using (public.es_master_de(campana_id)) with check (public.es_master_de(campana_id));
drop policy if exists "master de campana" on public.codex_lectores;
create policy "master de campana" on public.codex_lectores for all to authenticated
  using (public.es_master_de((select d.campana_id from public.codex_documentos d where d.id = documento_id)))
  with check (public.es_master_de((select d.campana_id from public.codex_documentos d where d.id = documento_id)));

/* ------------------------------------------------------ desde Foundry -- */

/* Un documento entero (lo manda hermandad-sync al cambiar). p_lectores: los
   actores de Foundry cuyos usuarios pueden ver el diario. */
create or replace function public.foundry_codex(p_clave text, p_doc jsonb, p_lectores text[] default '{}')
returns text
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
  lect text[];
  et   text[];
begin
  if jsonb_typeof(p_doc) <> 'object' or coalesce(p_doc ->> 'id', '') !~ '^[A-Za-z0-9]{1,40}$' then
    raise exception 'Documento no válido';
  end if;
  if pg_column_size(p_doc) > 4000000 or jsonb_typeof(coalesce(p_doc -> 'paginas', '[]')) <> 'array'
     or jsonb_array_length(coalesce(p_doc -> 'paginas', '[]')) > 1000 then
    raise exception 'Documento demasiado grande';
  end if;
  select coalesce(array_agg(distinct a.jugador_id), '{}') into lect
  from public.foundry_actores a join public.jugadores j on j.id = a.jugador_id and j.campana_id = camp
  where a.actor_id = any (coalesce(p_lectores, '{}'));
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

/* Tras la subida completa: fuera lo que ya no está en el Codex de Foundry. */
create or replace function public.foundry_codex_conservar(p_clave text, p_ids text[])
returns int
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
  n    int;
begin
  delete from public.codex_documentos where campana_id = camp and not (id = any (coalesce(p_ids, '{}')));
  get diagnostics n = row_count;
  return n;
end;
$$;

/* Las imágenes ya subidas (ruta → etag), para no volver a subirlas. */
create or replace function public.foundry_codex_recursos(p_clave text)
returns jsonb
language sql security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(ruta, coalesce(etag, '')), '{}'::jsonb)
  from public.codex_recursos where campana_id = public.foundry_campana(p_clave);
$$;

revoke execute on function public.foundry_codex(text, jsonb, text[]) from public;
grant execute on function public.foundry_codex(text, jsonb, text[]) to anon, authenticated;
revoke execute on function public.foundry_codex_conservar(text, text[]) from public;
grant execute on function public.foundry_codex_conservar(text, text[]) to anon, authenticated;
revoke execute on function public.foundry_codex_recursos(text) from public;
grant execute on function public.foundry_codex_recursos(text) to anon, authenticated;

/* ------------------------------------------------------- el jugador -- */

create or replace function public.codex_puede_leer(p_jugador text, d public.codex_documentos)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_jugador = any (d.lectores_foundry)
      or exists (select 1 from public.codex_lectores l where l.documento_id = d.id and l.jugador_id = p_jugador)
      or exists (select 1 from public.inventario i where i.jugador_id = p_jugador and i.visible and i.codex_id = d.id);
$$;
revoke execute on function public.codex_puede_leer(text, public.codex_documentos) from public, anon, authenticated;

/* Las imágenes que usa un documento: ruta → {url, ancho, alto} (solo las suyas). */
create or replace function public.codex_recursos_de(d public.codex_documentos)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(r.ruta, jsonb_build_object('url', r.url, 'ancho', r.ancho, 'alto', r.alto)), '{}'::jsonb)
  from public.codex_recursos r
  where r.campana_id = d.campana_id
    and (r.ruta in (d.portada, d.escena, d.contraportada, d.plantilla) or strpos(d.paginas::text, r.ruta) > 0);
$$;
revoke execute on function public.codex_recursos_de(public.codex_documentos) from public, anon, authenticated;

/* Lo que el jugador puede leer: por su petate, porque se lo da el máster o porque lo ve en Foundry. */
create or replace function public.get_mis_codex(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'titulo', d.titulo, 'categoria', d.categoria, 'resumen', d.resumen, 'propietario', d.propietario,
      'etiquetas', to_jsonb(d.etiquetas), 'paginas', jsonb_array_length(d.paginas),
      'portada', (select url from public.codex_recursos r where r.campana_id = d.campana_id and r.ruta = d.portada),
      'escena', (select url from public.codex_recursos r where r.campana_id = d.campana_id and r.ruta = d.escena),
      'objeto', (select i.item from public.inventario i where i.jugador_id = p_jugador and i.visible and i.codex_id = d.id limit 1)
    ) order by d.titulo)
    from public.codex_documentos d
    where d.campana_id = camp and public.codex_puede_leer(p_jugador, d)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_codex(p_jugador text, p_id text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  d    public.codex_documentos;
begin
  select * into d from public.codex_documentos where id = p_id and campana_id = camp;
  if not found or not public.codex_puede_leer(p_jugador, d) then
    raise exception 'Ese documento no lo tienes';
  end if;
  return jsonb_build_object(
    'id', d.id, 'titulo', d.titulo, 'categoria', d.categoria, 'carpeta', to_jsonb(d.carpeta), 'resumen', d.resumen,
    'propietario', d.propietario, 'etiquetas', to_jsonb(d.etiquetas), 'portada', d.portada, 'escena', d.escena,
    'contraportada', d.contraportada, 'plantilla', d.plantilla, 'area', d.area, 'areas_libro', d.areas_libro,
    'paginas', d.paginas, 'recursos', public.codex_recursos_de(d)
  );
end;
$$;

revoke execute on function public.get_mis_codex(text) from public;
grant execute on function public.get_mis_codex(text) to anon, authenticated;
revoke execute on function public.get_codex(text, text) from public;
grant execute on function public.get_codex(text, text) to anon, authenticated;

/* El máster: el documento con sus recursos (lee las tablas, pero así no repite la lógica). */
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
  return to_jsonb(d) || jsonb_build_object('recursos', public.codex_recursos_de(d));
end;
$$;
revoke execute on function public.get_codex_master(text) from public, anon;
grant execute on function public.get_codex_master(text) to authenticated;

/* ------------------------------------------- foundry_subir con codex_id -- */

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
