-- =============================================================================
-- La Hermandad del Alba · informes de misión
--
--   · Quien fue a un encargo del tablón (está apuntado) lo entrega con un
--     informe, con el formato de Discord. Uno por encargo, del grupo: cualquiera
--     de los apuntados lo escribe o lo corrige mientras espera al máster.
--   · El máster lo aprueba o lo devuelve con una nota (qué falta). Devuelto, se
--     corrige y se vuelve a entregar. Al aprobar puede dar oro a cada uno de
--     los que fueron (pasa a Foundry como cualquier cambio de oro).
--   · Un encargo hecho en la app pasa a Cumplida al aprobar el informe. Los del
--     tablón de Foundry se marcan allí (Foundry manda en su estado).
--   · Con el informe entregado ya no se apunta ni se borra nadie del encargo.
--   · Imágenes: los que fueron las suben al escribirlo (`subir_imagen_informe`)
--     y van en el texto como una línea `![pie](imagen:12)`, como en el
--     trasfondo. No esperan al máster como las de la crónica: el informe solo lo
--     ven él y los que fueron, y ya lo revisa entero. Al aprobarlo se borran
--     las que no quedaron en el texto.
--   · Avisos: al máster, cada vez que se entrega; a los del encargo, cuando se
--     entrega por primera vez y cuando el máster lo revisa.
--
-- Va después de 20270110000000_trasfondo_imagenes.sql. Idempotente.
-- =============================================================================

create table if not exists public.informes_mision (
  id           bigint generated always as identity primary key,
  mision_id    bigint not null unique references public.misiones (id) on delete cascade,
  campana_id   text not null references public.campanas (id) on delete cascade,
  autor_id     text references public.jugadores (id) on delete set null,   -- quien lo entregó (la última vez)
  texto        text not null check (char_length(texto) between 1 and 8000),
  estado       text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'devuelto')),
  nota         text not null default '' check (char_length(nota) <= 2000),  -- la del máster
  oro          numeric check (oro > 0),                                     -- el que dio a cada uno al aprobar
  devoluciones int not null default 0,
  entregado_at timestamptz not null default now(),
  revisado_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists informes_mision_pendientes on public.informes_mision (campana_id) where estado = 'pendiente';

alter table public.informes_mision enable row level security;
drop policy if exists "master de campana" on public.informes_mision;
create policy "master de campana" on public.informes_mision for select to authenticated
  using (public.es_master_de(campana_id));

-- Las imágenes del informe (data URL, reducidas en el navegador). Cuelgan del
-- encargo: se suben mientras se escribe, antes de que exista el informe.
create table if not exists public.informes_imagenes (
  id          bigint generated always as identity primary key,
  mision_id   bigint not null references public.misiones (id) on delete cascade,
  campana_id  text not null references public.campanas (id) on delete cascade,
  jugador_id  text references public.jugadores (id) on delete set null,      -- quien la subió
  imagen      text not null check (left(imagen, 40) ~ '^data:image/(jpeg|png|webp);base64,' and octet_length(imagen) <= 900000),
  ancho       int check (ancho between 1 and 4000),
  alto        int check (alto between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index if not exists informes_imagenes_mision on public.informes_imagenes (mision_id);
alter table public.informes_imagenes enable row level security;
drop policy if exists "master de campana" on public.informes_imagenes;
create policy "master de campana" on public.informes_imagenes for select to authenticated
  using (public.es_master_de(campana_id));

-- ------------------------------------------------------------ jugador ----
create or replace function public.entregar_informe(p_jugador text, p_mision bigint, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp    text := public.campana_asincrona(p_jugador);
  m       public.misiones;
  inf     public.informes_mision;
  v_txt   text := btrim(coalesce(p_texto, ''));
  v_quien text := public.nombre_pj(p_jugador);
  x       text;
begin
  select * into m from public.misiones where id = p_mision and campana_id = camp for update;
  if not found then
    raise exception 'Misión desconocida';
  end if;
  if not exists (select 1 from public.misiones_apuntados where mision_id = m.id and jugador_id = p_jugador) then
    raise exception 'Solo entregan el informe quienes fueron al encargo';
  end if;
  if v_txt = '' then
    raise exception 'Escribe el informe';
  end if;
  if char_length(v_txt) > 8000 then
    raise exception 'El informe, como mucho, 8.000 letras';
  end if;

  select * into inf from public.informes_mision where mision_id = m.id for update;
  if inf.id is null then
    if not m.visible then
      raise exception 'Ese encargo ya no está en el tablón';
    end if;
    insert into public.informes_mision (mision_id, campana_id, autor_id, texto) values (m.id, camp, p_jugador, v_txt);
    perform public.encolar_aviso(camp, null, true, '📜 Informe de misión: ' || m.titulo, v_quien || ' entrega el encargo. Espera tu visto bueno.', '#/master/tablon?ver=informes');
    -- Los compañeros se enteran de que ya está entregado.
    for x in select a.jugador_id from public.misiones_apuntados a join public.jugadores j on j.id = a.jugador_id
             where a.mision_id = m.id and j.activo and a.jugador_id <> p_jugador loop
      perform public.encolar_aviso(camp, x, false, '📜 Informe entregado: ' || m.titulo, v_quien || ' lo ha entregado al máster.', '#/j/' || x || '/tablon');
    end loop;
    return;
  end if;

  if inf.estado = 'aprobado' then
    raise exception 'Ese informe ya está aprobado';
  end if;
  update public.informes_mision set texto = v_txt, autor_id = p_jugador, estado = 'pendiente', entregado_at = now()
  where id = inf.id;
  -- Corregido tras devolverlo: el máster vuelve a tenerlo pendiente. (Retocarlo mientras espera no avisa.)
  if inf.estado = 'devuelto' then
    perform public.encolar_aviso(camp, null, true, '📜 Informe corregido: ' || m.titulo, v_quien || ' lo vuelve a entregar.', '#/master/tablon?ver=informes');
  end if;
end;
$$;

-- Los informes de los encargos en los que va el jugador (también los ya descolgados del tablón).
create or replace function public.get_mis_informes(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'mision_id', m.id, 'titulo', m.titulo, 'mision_estado', m.estado, 'visible', m.visible,
      'texto', i.texto, 'estado', i.estado, 'nota', i.nota, 'oro', i.oro, 'devoluciones', i.devoluciones,
      'autor', case when i.autor_id is null then null else public.nombre_pj(i.autor_id) end,
      'entregado_at', i.entregado_at, 'revisado_at', i.revisado_at
    ) order by (i.estado = 'aprobado'), i.entregado_at desc)
    from public.informes_mision i
    join public.misiones m on m.id = i.mision_id
    where i.campana_id = camp
      and exists (select 1 from public.misiones_apuntados a where a.mision_id = m.id and a.jugador_id = p_jugador)
  ), '[]'::jsonb);
end;
$$;

-- Una imagen para el informe (de quien fue al encargo, mientras no esté aprobado). Devuelve su id.
create or replace function public.subir_imagen_informe(p_jugador text, p_mision bigint, p_imagen text, p_ancho int, p_alto int)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  m    public.misiones;
  est  text;
  v_id bigint;
begin
  select * into m from public.misiones where id = p_mision and campana_id = camp;
  if not found then
    raise exception 'Misión desconocida';
  end if;
  if not exists (select 1 from public.misiones_apuntados where mision_id = m.id and jugador_id = p_jugador) then
    raise exception 'Solo entregan el informe quienes fueron al encargo';
  end if;
  select estado into est from public.informes_mision where mision_id = m.id;
  if est = 'aprobado' then
    raise exception 'Ese informe ya está aprobado';
  end if;
  if est is null and not m.visible then
    raise exception 'Ese encargo ya no está en el tablón';
  end if;
  if left(coalesce(p_imagen, ''), 40) !~ '^data:image/(jpeg|png|webp);base64,' then
    raise exception 'Eso no es una imagen';
  end if;
  if octet_length(p_imagen) > 900000 then
    raise exception 'La imagen es demasiado grande';
  end if;
  if (select count(*) from public.informes_imagenes where mision_id = m.id) >= 30 then
    raise exception 'El informe ya tiene 30 imágenes';
  end if;
  insert into public.informes_imagenes (mision_id, campana_id, jugador_id, imagen, ancho, alto)
  values (m.id, camp, p_jugador, p_imagen, p_ancho, p_alto)
  returning id into v_id;
  return v_id;
end;
$$;

-- El jugador ve las de los encargos a los que fue.
create or replace function public.get_imagen_informe(p_jugador text, p_id bigint)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return (
    select i.imagen from public.informes_imagenes i
    where i.id = p_id and i.campana_id = camp
      and exists (select 1 from public.misiones_apuntados a where a.mision_id = i.mision_id and a.jugador_id = p_jugador)
  );
end;
$$;

-- Con el informe entregado, ya no se apunta ni se borra nadie.
create or replace function public.apuntarse_mision(p_jugador text, p_mision bigint, p_si boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  m    public.misiones;
begin
  select * into m from public.misiones where id = p_mision and campana_id = camp and visible for update;
  if not found then
    raise exception 'Misión desconocida';
  end if;
  if m.estado <> 'abierta' then
    raise exception 'Esa misión ya no admite cambios';
  end if;
  if exists (select 1 from public.informes_mision where mision_id = m.id) then
    raise exception 'Ese encargo ya tiene el informe entregado';
  end if;
  if p_si then
    if m.plazas is not null and (select count(*) from public.misiones_apuntados where mision_id = m.id) >= m.plazas then
      raise exception 'No quedan plazas';
    end if;
    insert into public.misiones_apuntados (mision_id, jugador_id) values (m.id, p_jugador) on conflict do nothing;
  else
    delete from public.misiones_apuntados where mision_id = m.id and jugador_id = p_jugador;
  end if;
end;
$$;

-- ------------------------------------------------------------- máster ----
create or replace function public.informes_mision_master(p_campana text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'mision_id', m.id, 'titulo', m.titulo, 'mision_estado', m.estado, 'visible', m.visible,
      'foundry', m.foundry_ref is not null, 'recompensa', m.recompensa,
      'texto', i.texto, 'estado', i.estado, 'nota', i.nota, 'oro', i.oro, 'devoluciones', i.devoluciones,
      'autor', case when i.autor_id is null then null else public.nombre_pj(i.autor_id) end,
      'entregado_at', i.entregado_at, 'revisado_at', i.revisado_at,
      'apuntados', coalesce((
        select jsonb_agg(jsonb_build_object('id', a.jugador_id, 'nombre', public.nombre_pj(a.jugador_id)) order by a.created_at)
        from public.misiones_apuntados a where a.mision_id = m.id
      ), '[]'::jsonb)
    ) order by (i.estado <> 'pendiente'), (i.estado = 'aprobado'), i.entregado_at desc)
    from public.informes_mision i
    join public.misiones m on m.id = i.mision_id
    where i.campana_id = p_campana
  ), '[]'::jsonb);
end;
$$;

-- Aprobar (con oro para cada uno de los que fueron, si se quiere) o devolver con una nota.
create or replace function public.revisar_informe(p_informe bigint, p_aprobar boolean, p_nota text default '', p_oro numeric default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  inf    public.informes_mision;
  m      public.misiones;
  v_nota text := btrim(coalesce(p_nota, ''));
  v_oro  numeric := case when p_aprobar and coalesce(p_oro, 0) > 0 then round(p_oro, 2) end;
  x      text;
begin
  select * into inf from public.informes_mision where id = p_informe for update;
  if inf.id is null or not public.es_master_de(inf.campana_id) then
    raise exception 'Informe desconocido';
  end if;
  if inf.estado <> 'pendiente' then
    raise exception 'Ese informe ya está revisado';
  end if;
  if char_length(v_nota) > 2000 then
    raise exception 'La nota, como mucho, 2.000 letras';
  end if;
  if not p_aprobar and v_nota = '' then
    raise exception 'Para devolverlo, di qué le falta';
  end if;
  if v_oro > 100000 then
    raise exception 'Demasiado oro';
  end if;
  select * into m from public.misiones where id = inf.mision_id;

  update public.informes_mision set
    estado = case when p_aprobar then 'aprobado' else 'devuelto' end,
    nota = v_nota,
    oro = v_oro,
    devoluciones = devoluciones + case when p_aprobar then 0 else 1 end,
    revisado_at = now()
  where id = inf.id;

  if p_aprobar then
    if v_oro is not null then
      update public.jugadores set oro = coalesce(oro, 0) + v_oro
      where activo and id in (select jugador_id from public.misiones_apuntados where mision_id = m.id);
    end if;
    -- Las imágenes que se subieron y no quedaron en el texto ya no hacen falta.
    delete from public.informes_imagenes
    where mision_id = m.id
      and not id = any (array(select (regexp_matches(inf.texto, 'imagen:([0-9]+)', 'g'))[1]::bigint));
    -- Los de Foundry se marcan allí; los de la app, aquí.
    if m.foundry_ref is null then
      update public.misiones set estado = 'cumplida' where id = m.id;
    end if;
  end if;

  for x in select a.jugador_id from public.misiones_apuntados a join public.jugadores j on j.id = a.jugador_id
           where a.mision_id = m.id and j.activo loop
    perform public.encolar_aviso(inf.campana_id, x, false,
      case when p_aprobar then '✅ Encargo cumplido: ' else '↩️ Informe devuelto: ' end || m.titulo,
      coalesce(nullif(concat_ws(' · ', case when v_oro is not null then '+' || public.cifra(v_oro) || ' po para cada uno' end, nullif(v_nota, '')), ''),
               'El máster ha aprobado el informe.'),
      '#/j/' || x || '/tablon');
  end loop;
end;
$$;

revoke execute on function public.entregar_informe(text, bigint, text) from public;
revoke execute on function public.subir_imagen_informe(text, bigint, text, int, int) from public;
revoke execute on function public.get_imagen_informe(text, bigint) from public;
grant execute on function public.subir_imagen_informe(text, bigint, text, int, int) to anon, authenticated;
grant execute on function public.get_imagen_informe(text, bigint) to anon, authenticated;
revoke execute on function public.get_mis_informes(text) from public;
grant execute on function public.entregar_informe(text, bigint, text) to anon, authenticated;
grant execute on function public.get_mis_informes(text) to anon, authenticated;
revoke execute on function public.informes_mision_master(text) from public, anon;
revoke execute on function public.revisar_informe(bigint, boolean, text, numeric) from public, anon;
grant execute on function public.informes_mision_master(text) to authenticated;
grant execute on function public.revisar_informe(bigint, boolean, text, numeric) to authenticated;
