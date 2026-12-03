-- =============================================================================
-- La Hermandad del Alba · Codex HDA: lectura compartida (sin cercanía)
--
--   Quien puede leer un documento (un jugador, o el máster) invita a jugadores
--   de la campaña. Los invitados lo pueden leer mientras dure la lectura y, si
--   se unen, siguen sus páginas (y si ve el libro abierto o una página); el
--   zoom y el desplazamiento son de cada uno.
--
--   · codex_lecturas: una lectura. anfitrion = el jugador que la abre (null: el
--     máster). Está viva mientras activa y el anfitrión dé señales (vivo_at, cada
--     30 s desde el lector): si cierra la app sin terminarla, a los 2 min se acaba.
--   · Las RPC valen para el jugador (p_jugador) y para el máster (p_jugador null,
--     con sesión de máster de la campaña).
--   · Invitar manda un aviso push al invitado.
--   · get_mis_codex da también los objetos del petate que son cada documento.
--
-- Va después de 20261229000000_codex_objetos.sql. Idempotente.
-- Redefine codex_puede_leer y get_mis_codex (de 20261228000000_codex.sql).
-- =============================================================================

create table if not exists public.codex_lecturas (
  id           uuid primary key default gen_random_uuid(),
  documento_id text not null references public.codex_documentos(id) on delete cascade,
  campana_id   text not null references public.campanas(id) on delete cascade,
  anfitrion    text references public.jugadores(id) on delete cascade,
  invitados    text[] not null default '{}',
  unidos       text[] not null default '{}',
  indice       int not null default -1,
  pliego       boolean not null default true,
  activa       boolean not null default true,
  creada_at    timestamptz not null default now(),
  vivo_at      timestamptz not null default now()
);
create index if not exists codex_lecturas_activas on public.codex_lecturas (documento_id) where activa;
alter table public.codex_lecturas enable row level security;
drop policy if exists "master de campana" on public.codex_lecturas;
create policy "master de campana" on public.codex_lecturas for all to authenticated
  using (public.es_master_de(campana_id)) with check (public.es_master_de(campana_id));

create or replace function public.codex_lectura_viva(l public.codex_lecturas)
returns boolean
language sql stable set search_path = public
as $$ select l.activa and l.vivo_at > now() - interval '2 minutes' $$;

create or replace function public.codex_puede_leer(p_jugador text, d public.codex_documentos)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_jugador = any (d.lectores_foundry)
      or exists (select 1 from public.codex_lectores l where l.documento_id = d.id and l.jugador_id = p_jugador)
      or exists (select 1 from public.inventario i where i.jugador_id = p_jugador and i.visible and i.codex_id = d.id)
      -- Invitado a una lectura compartida que sigue viva.
      or exists (select 1 from public.codex_lecturas l where l.documento_id = d.id and p_jugador = any (l.invitados)
                 and public.codex_lectura_viva(l));
$$;
revoke execute on function public.codex_puede_leer(text, public.codex_documentos) from public, anon, authenticated;

/* Quién llama: el jugador (su campaña) o, con p_jugador null, el máster de `p_campana`. */
create or replace function public.codex_quien(p_jugador text, p_campana text)
returns text
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_jugador is null then
    if not public.es_master_de(p_campana) then
      raise exception 'Solo el máster';
    end if;
    return p_campana;
  end if;
  if public.campana_asincrona(p_jugador) is distinct from p_campana then
    raise exception 'Eso no es de tu campaña';
  end if;
  return p_campana;
end;
$$;
revoke execute on function public.codex_quien(text, text) from public, anon, authenticated;

/* Abre una lectura e invita (cierra la que tuviera abierta el mismo anfitrión). */
create or replace function public.abrir_lectura(p_jugador text, p_doc text, p_invitados text[])
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  d     public.codex_documentos;
  invs  text[];
  nuevo uuid;
  quien text;
  x     text;
begin
  select * into d from public.codex_documentos where id = p_doc;
  if not found then
    raise exception 'Documento desconocido';
  end if;
  perform public.codex_quien(p_jugador, d.campana_id);
  if p_jugador is not null and not public.codex_puede_leer(p_jugador, d) then
    raise exception 'Ese documento no lo tienes';
  end if;
  select coalesce(array_agg(distinct j.id), '{}') into invs
  from public.jugadores j
  where j.id = any (coalesce(p_invitados, '{}')) and j.campana_id = d.campana_id and j.activo and not j.pnj
    and j.id is distinct from p_jugador;
  if cardinality(invs) = 0 then
    raise exception 'Elige a quién invitas';
  end if;
  if cardinality(invs) > 8 then
    raise exception 'Como mucho, ocho invitados';
  end if;

  update public.codex_lecturas set activa = false
  where activa and campana_id = d.campana_id and anfitrion is not distinct from p_jugador;
  insert into public.codex_lecturas (documento_id, campana_id, anfitrion, invitados)
  values (d.id, d.campana_id, p_jugador, invs)
  returning id into nuevo;

  quien := case when p_jugador is null then 'El máster' else public.nombre_pj(p_jugador) end;
  foreach x in array invs loop
    perform public.encolar_aviso(d.campana_id, x, false, '📖 Lectura compartida',
      quien || ' te invita a leer «' || d.titulo || '»', '#/j/' || x || '/lectura/' || nuevo);
  end loop;
  return nuevo;
end;
$$;

/* El anfitrión pasa de página (y da señales de vida). */
create or replace function public.mover_lectura(p_jugador text, p_id uuid, p_indice int, p_pliego boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  l public.codex_lecturas;
begin
  select * into l from public.codex_lecturas where id = p_id for update;
  if not found or l.anfitrion is distinct from p_jugador then
    raise exception 'Esa lectura no es tuya';
  end if;
  perform public.codex_quien(p_jugador, l.campana_id);
  if not l.activa then
    raise exception 'La lectura ya ha terminado';
  end if;
  update public.codex_lecturas
  set indice = greatest(-1, least(coalesce(p_indice, -1), 10000)), pliego = coalesce(p_pliego, true), vivo_at = now()
  where id = p_id;
end;
$$;

create or replace function public.cerrar_lectura(p_jugador text, p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  l public.codex_lecturas;
begin
  select * into l from public.codex_lecturas where id = p_id for update;
  if not found or l.anfitrion is distinct from p_jugador then
    raise exception 'Esa lectura no es tuya';
  end if;
  perform public.codex_quien(p_jugador, l.campana_id);
  update public.codex_lecturas set activa = false where id = p_id;
end;
$$;

/* El invitado se une (o se va). */
create or replace function public.unirse_lectura(p_jugador text, p_id uuid, p_si boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  l public.codex_lecturas;
begin
  select * into l from public.codex_lecturas where id = p_id for update;
  if not found or p_jugador is null or not p_jugador = any (l.invitados) then
    raise exception 'No estás invitado a esa lectura';
  end if;
  perform public.codex_quien(p_jugador, l.campana_id);
  update public.codex_lecturas
  set unidos = case when p_si then array(select distinct unnest(unidos || p_jugador)) else array_remove(unidos, p_jugador) end
  where id = p_id;
end;
$$;

/* Cómo va la lectura: para el anfitrión y los invitados. */
create or replace function public.get_lectura(p_jugador text, p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  l public.codex_lecturas;
begin
  select * into l from public.codex_lecturas where id = p_id;
  if not found or not (l.anfitrion is not distinct from p_jugador or p_jugador = any (l.invitados)) then
    raise exception 'Esa lectura no es para ti';
  end if;
  perform public.codex_quien(p_jugador, l.campana_id);
  return jsonb_build_object(
    'id', l.id, 'documento_id', l.documento_id,
    'titulo', (select titulo from public.codex_documentos where id = l.documento_id),
    'anfitrion', case when l.anfitrion is null then 'El máster' else public.nombre_pj(l.anfitrion) end,
    'indice', l.indice, 'pliego', l.pliego, 'viva', public.codex_lectura_viva(l),
    'invitados', coalesce((select jsonb_agg(jsonb_build_object('id', x, 'nombre', public.nombre_pj(x), 'unido', x = any (l.unidos)) order by x)
                           from unnest(l.invitados) x), '[]'::jsonb)
  );
end;
$$;

/* Las invitaciones vivas que tiene un jugador. */
create or replace function public.mis_invitaciones_lectura(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', l.id, 'documento_id', l.documento_id, 'titulo', d.titulo,
      'anfitrion', case when l.anfitrion is null then 'El máster' else public.nombre_pj(l.anfitrion) end
    ) order by l.creada_at desc)
    from public.codex_lecturas l join public.codex_documentos d on d.id = l.documento_id
    where l.campana_id = camp and p_jugador = any (l.invitados) and public.codex_lectura_viva(l)
  ), '[]'::jsonb);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.abrir_lectura(text, text, text[])', 'public.mover_lectura(text, uuid, int, boolean)',
    'public.cerrar_lectura(text, uuid)', 'public.unirse_lectura(text, uuid, boolean)',
    'public.get_lectura(text, uuid)', 'public.mis_invitaciones_lectura(text)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;

/* Lo que el jugador puede leer, con los objetos de su petate que son cada documento. */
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
      'objeto', (select i.item from public.inventario i where i.jugador_id = p_jugador and i.visible and i.codex_id = d.id limit 1),
      'inventario', coalesce((select jsonb_agg(i.id) from public.inventario i where i.jugador_id = p_jugador and i.visible and i.codex_id = d.id), '[]'::jsonb)
    ) order by d.titulo)
    from public.codex_documentos d
    where d.campana_id = camp and public.codex_puede_leer(p_jugador, d)
  ), '[]'::jsonb);
end;
$$;
