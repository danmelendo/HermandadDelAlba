-- =============================================================================
-- La Hermandad del Alba · imágenes en la crónica
--
--   · Una publicación puede llevar imágenes (hasta 4), guardadas como data URL
--     (las reduce el navegador antes de subirlas).
--   · Las de un jugador esperan al máster: mientras están «pendiente» solo las
--     ven él y el máster, y no van a Discord. Las del máster salen ya aprobadas.
--   · Aprobada → a Discord (si la publicación no es privada) y aviso al autor.
--     Retirada o borrada → se borra también de Discord.
--   · Una publicación solo con imagen lleva el texto «…» (como «Continuar» sin texto):
--     ni la app ni Discord lo enseñan.
--
-- Va después de 20261220000000_fichas_pnj.sql. Idempotente.
-- Redefine publicacion_json (de 20261217000000_decide_el_master.sql) y
-- publicacion_avisos (de 20261219000000_sumar_al_hilo.sql).
-- =============================================================================

create table if not exists public.imagenes_pub (
  id             bigint generated always as identity primary key,
  publicacion_id bigint not null references public.publicaciones (id) on delete cascade,
  canal_id       bigint not null references public.canales (id) on delete cascade,  -- para borrarla de Discord aunque ya no esté la publicación
  jugador_id     text references public.jugadores (id) on delete cascade,           -- quien la sube; null: el máster
  imagen         text not null check (left(imagen, 40) ~ '^data:image/(jpeg|png|webp);base64,' and octet_length(imagen) <= 900000),
  ancho          int check (ancho between 1 and 4000),
  alto           int check (alto between 1 and 4000),
  estado         text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  a_discord      boolean not null default false,
  discord_id     text,
  created_at     timestamptz not null default now(),
  revisada_at    timestamptz
);
create index if not exists imagenes_pub_publicacion on public.imagenes_pub (publicacion_id);
create index if not exists imagenes_pub_pendientes on public.imagenes_pub (id) where estado = 'pendiente' or a_discord;

alter table public.imagenes_pub enable row level security;
drop policy if exists "master de campana" on public.imagenes_pub;
create policy "master de campana" on public.imagenes_pub for all to authenticated
  using (public.es_master_de(public.campana_de_canal(canal_id)))
  with check (public.es_master_de(public.campana_de_canal(canal_id)));

-- ------------------------------------------------------------ triggers ---
create or replace function public.imagen_antes()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  p public.publicaciones;
begin
  select * into p from public.publicaciones where id = new.publicacion_id;
  if tg_op = 'INSERT' then
    new.canal_id := p.canal_id;
  end if;
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado then
    new.revisada_at := now();
    -- Ya no está aprobada: fuera de Discord.
    if old.estado = 'aprobada' then
      if old.discord_id is not null then
        insert into public.discord_borrar (canal_id, message_id) values (old.canal_id, old.discord_id);
      end if;
      new.discord_id := null;
      new.a_discord := false;
    end if;
  end if;
  -- Recién aprobada (o del máster): a Discord, como su publicación.
  if new.estado = 'aprobada' and (tg_op = 'INSERT' or old.estado <> 'aprobada') then
    new.a_discord := not p.privado and p.origen <> 'discord'
                     and exists (select 1 from public.canales_discord where canal_id = p.canal_id);
  end if;
  return new;
end;
$$;

create or replace function public.imagen_despues()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  camp text;
  p    public.publicaciones;
  hilo bigint;
begin
  if tg_op = 'DELETE' then
    if old.discord_id is not null then
      insert into public.discord_borrar (canal_id, message_id) values (old.canal_id, old.discord_id);
      perform public.avisar_discord();
    end if;
    return old;
  end if;

  camp := public.campana_de_canal(new.canal_id);
  select * into p from public.publicaciones where id = new.publicacion_id;
  hilo := coalesce(p.responde_a, p.id);

  if tg_op = 'INSERT' and new.estado = 'pendiente' then
    perform public.encolar_aviso(camp, null, true, '📷 Imagen por aprobar · ' || p.autor,
      nullif(left(p.texto, 160), '…'), '#/master/cronica/' || hilo);
  elsif tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.jugador_id is not null then
    if new.estado = 'aprobada' then
      perform public.encolar_aviso(camp, new.jugador_id, false, '📷 El máster ha aprobado tu imagen', null,
        '#/j/' || new.jugador_id || '/cronica/' || hilo);
    elsif new.estado = 'rechazada' then
      perform public.encolar_aviso(camp, new.jugador_id, false, '📷 El máster no ha aprobado tu imagen', null,
        '#/j/' || new.jugador_id || '/cronica/' || hilo);
    end if;
  end if;

  if new.a_discord or (tg_op = 'UPDATE' and old.estado = 'aprobada' and new.estado <> 'aprobada') then
    perform public.avisar_discord();
  end if;
  return new;
end;
$$;

drop trigger if exists imagen_antes on public.imagenes_pub;
create trigger imagen_antes before insert or update on public.imagenes_pub
  for each row execute function public.imagen_antes();
drop trigger if exists imagen_despues on public.imagenes_pub;
create trigger imagen_despues after insert or update of estado, a_discord or delete on public.imagenes_pub
  for each row execute function public.imagen_despues();

-- ------------------------------------------------------- el jugador ------
-- Adjunta una imagen a una publicación suya recién hecha. Queda pendiente.
create or replace function public.adjuntar_imagen(p_jugador text, p_publicacion bigint, p_imagen text, p_ancho int default null, p_alto int default null)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  p     public.publicaciones;
  nuevo bigint;
begin
  select * into p from public.publicaciones where id = p_publicacion;
  if not found or p.jugador_id is distinct from p_jugador or p.origen <> 'web'
     or public.campana_de_canal(p.canal_id) <> camp then
    raise exception 'Publicación desconocida';
  end if;
  if p.created_at < now() - interval '30 minutes' then
    raise exception 'Las imágenes se añaden al publicar';
  end if;
  if coalesce(left(p_imagen, 40), '') !~ '^data:image/(jpeg|png|webp);base64,' or octet_length(p_imagen) > 900000 then
    raise exception 'La imagen no vale (JPEG, PNG o WebP, y menos de 900 KB)';
  end if;
  if (select count(*) from public.imagenes_pub where publicacion_id = p.id) >= 4 then
    raise exception 'Como mucho, cuatro imágenes por publicación';
  end if;
  if (select count(*) from public.imagenes_pub where jugador_id = p_jugador and estado = 'pendiente') >= 10 then
    raise exception 'Ya tienes 10 imágenes esperando al máster';
  end if;
  if (select count(*) from public.imagenes_pub where jugador_id = p_jugador and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Demasiadas imágenes hoy: espera a mañana';
  end if;

  insert into public.imagenes_pub (publicacion_id, canal_id, jugador_id, imagen, ancho, alto, estado)
  values (p.id, p.canal_id, p_jugador, p_imagen, p_ancho, p_alto, 'pendiente')
  returning id into nuevo;
  return nuevo;
end;
$$;
revoke execute on function public.adjuntar_imagen(text, bigint, text, int, int) from public;
grant execute on function public.adjuntar_imagen(text, bigint, text, int, int) to anon, authenticated;

-- La imagen, si el jugador puede verla: aprobada y en un hilo que ve, o suya.
create or replace function public.get_imagen(p_jugador text, p_id bigint)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  i    public.imagenes_pub;
  p    public.publicaciones;
begin
  select * into i from public.imagenes_pub where id = p_id;
  if not found then return null; end if;
  select * into p from public.publicaciones where id = i.publicacion_id;
  if public.campana_de_canal(p.canal_id) <> camp then return null; end if;
  if i.jugador_id = p_jugador
     or (i.estado = 'aprobada' and public.ve_hilo(p_jugador, coalesce(p.responde_a, p.id))) then
    return i.imagen;
  end if;
  return null;
end;
$$;
revoke execute on function public.get_imagen(text, bigint) from public;
grant execute on function public.get_imagen(text, bigint) to anon, authenticated;

-- ------------------------------------------------- publicacion_json ------
-- Igual que en 20261217000000_decide_el_master.sql, más las imágenes que ve
-- el jugador (sin los datos: van aparte, con get_imagen) y cuántas esperan al máster.
create or replace function public.publicacion_json(p public.publicaciones, p_jugador text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id, 'canal_id', p.canal_id, 'jugador_id', p.jugador_id, 'autor', p.autor,
    'color', (select color from public.jugadores where id = p.jugador_id),
    'tipo', p.tipo, 'texto', p.texto, 'destinatario', p.destinatario,
    'destinatario_nombre', case when p.destinatario is not null then public.nombre_pj(p.destinatario) end,
    'con_quien', public.con_json(p),
    'para', p.para, 'para_nombre', case when p.para is not null then public.nombre_pj(p.para) end,
    'responde_a', p.responde_a,
    'habilidad', p.habilidad, 'tirada', p.tirada, 'que', p.que, 'modo', p.modo, 'dado', p.dado,
    'bono', p.bono, 'extra', p.extra, 'dados', to_jsonb(p.dados),
    -- La CD de una petición es secreta hasta que el máster cierra el hilo (o la enseña).
    'cd', case when p.tipo <> 'peticion' or p.cd_visible
                    or (select estado from public.publicaciones where id = p.responde_a) in ('resuelta', 'rechazada', 'vista')
               then p.cd end,
    'cd_visible', p.cd_visible,
    'privado', p.privado, 'estado', p.estado,
    'resultado', p.resultado, 'respuesta_dm', p.respuesta_dm, 'efectos', p.efectos, 'origen', p.origen,
    'created_at', p.created_at, 'resuelta_at', p.resuelta_at,
    -- En la raíz de un hilo: ¿ha intervenido ya el máster? (si no, al jugador no se le dice «Espera al máster»)
    'master_dentro', case when p.responde_a is null then exists (select 1 from public.publicaciones h where h.responde_a = p.id and h.origen = 'master') end,
    'imagenes', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'estado', i.estado, 'ancho', i.ancho, 'alto', i.alto) order by i.id)
      from public.imagenes_pub i
      where i.publicacion_id = p.id and (i.estado = 'aprobada' or i.jugador_id = p_jugador)
    ), '[]'::jsonb),
    'imagenes_en_espera', (
      select count(*) from public.imagenes_pub i
      where i.publicacion_id = p.id and i.estado = 'pendiente' and i.jugador_id is distinct from p_jugador
    )
  );
$$;

-- ------------------------------------------------------------- push ------
-- Igual que en 20261219000000_sumar_al_hilo.sql, salvo que una publicación
-- solo con imagen («…») avisa con «📷 Imagen» en vez de con el texto.
create or replace function public.publicacion_avisos()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_de_canal(new.canal_id);
  r     public.publicaciones;
  x     text;
  cuerpo text := case when new.texto = '…' then '📷 Imagen' else left(new.texto, 160) end;
begin
  if tg_op = 'INSERT' then
    -- Petición de tirada: a quien tiene que tirar.
    if new.tipo = 'peticion' and new.para is not null then
      -- Lleva al hilo, que es donde se tira (salvo a quien no lo ve: escucha a escondidas).
      perform public.encolar_aviso(camp, new.para, false, '🎲 Te piden tirar ' || coalesce(new.habilidad, ''),
        nullif(new.texto, 'Tira.'),
        '#/j/' || new.para || '/cronica'
          || case when new.responde_a is not null and public.ve_hilo(new.para, new.responde_a) then '/' || new.responde_a else '' end);

    -- Respuesta en un hilo: a los participantes (menos quien escribe).
    elsif new.responde_a is not null then
      select * into r from public.publicaciones where id = new.responde_a;
      for x in select unnest(public.participantes(r.id)) loop
        continue when x = new.jugador_id;
        perform public.encolar_aviso(camp, x, false,
          case when x = any (new.con) then new.autor || ' te suma a la conversación'
               else new.autor || ' en el hilo de ' || r.autor end,
          cuerpo, '#/j/' || x || '/cronica/' || r.id);
      end loop;

    -- Hilo nuevo de un jugador.
    elsif new.jugador_id is not null then
      for x in select distinct unnest(array_remove(new.con || new.destinatario, null)) loop
        continue when x = new.jugador_id;
        perform public.encolar_aviso(camp, x, false,
          new.autor || case when new.privado then ' te habla en privado' else ' quiere algo contigo' end,
          cuerpo, '#/j/' || x || '/cronica/' || new.id);
      end loop;
      if new.estado = 'pendiente' then
        perform public.encolar_aviso(camp, null, true, 'Te espera: ' || new.autor, cuerpo, '#/master/cronica/' || new.id);
      end if;
    end if;

  else -- UPDATE de la raíz de un hilo
    if new.responde_a is null and new.estado is distinct from old.estado then
      if new.estado = 'pendiente' and old.estado in ('espera', 'libre') then
        perform public.encolar_aviso(camp, null, true,
          case when old.estado = 'espera' then '🎲 Ya han tirado en el hilo de ' else 'Te espera el hilo de ' end || new.autor,
          cuerpo, '#/master/cronica/' || new.id);
      elsif new.estado in ('resuelta', 'rechazada') then
        for x in select unnest(public.participantes(new.id)) loop
          perform public.encolar_aviso(camp, x, false, 'El máster ha cerrado el hilo de ' || new.autor,
            coalesce(new.respuesta_dm, cuerpo), '#/j/' || x || '/cronica/' || new.id);
        end loop;
      end if;
    end if;
  end if;
  return null;
end;
$$;
