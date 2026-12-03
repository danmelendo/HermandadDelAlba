-- =============================================================================
-- La Hermandad del Alba · notificaciones push
--
--   · `suscripciones_push`: cada móvil suscrito (de un jugador o del máster).
--     El jugador se suscribe por RPC (no tiene cuenta); el máster, con su sesión.
--   · `avisos_push`: la cola. La llenan los triggers de publicaciones y
--     misiones; la vacía la Edge Function `push` (supabase/functions/push), a
--     la que llaman avisar_push() (pg_cron cada minuto y los triggers) con la
--     URL y la clave guardadas en Vault, como la de Discord.
--   · Qué se avisa: al jugador, que le piden tirar, que le hablan en privado,
--     que hay respuestas en sus hilos, que se ha resuelto uno, misiones nuevas;
--     al máster, lo que le espera y que ya han tirado.
--
-- Va después de 20261209000000_musica.sql. Idempotente.
-- =============================================================================

create table if not exists public.suscripciones_push (
  id          bigserial primary key,
  endpoint    text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  campana_id  text not null references public.campanas (id) on delete cascade,
  jugador_id  text references public.jugadores (id) on delete cascade,
  master_user uuid references auth.users (id) on delete cascade,
  creada_at   timestamptz not null default now(),
  check ((jugador_id is null) <> (master_user is null))
);
alter table public.suscripciones_push enable row level security;

create table if not exists public.avisos_push (
  id          bigserial primary key,
  campana_id  text not null,
  jugador_id  text,              -- a quién (jugador)
  al_master   boolean not null default false,
  titulo      text not null,
  cuerpo      text,
  url         text,              -- ruta de la app (#/…)
  creado_at   timestamptz not null default now(),
  enviado_at  timestamptz
);
alter table public.avisos_push enable row level security;
create index if not exists avisos_push_pendientes on public.avisos_push (id) where enviado_at is null;

-- Sin políticas para anon. El máster ve y borra sus suscripciones.
drop policy if exists "sus suscripciones" on public.suscripciones_push;
create policy "sus suscripciones" on public.suscripciones_push for all to authenticated
  using (master_user = auth.uid()) with check (master_user = auth.uid() and public.es_master_de(campana_id));

-- ------------------------------------------------------------- suscribirse --
create or replace function public.suscribir_push(p_jugador text, p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text;
begin
  select campana_id into camp from public.jugadores where id = p_jugador and activo;
  if camp is null then
    raise exception 'Jugador desconocido';
  end if;
  if p_endpoint !~ '^https://' then
    raise exception 'Suscripción no válida';
  end if;
  insert into public.suscripciones_push (endpoint, p256dh, auth, campana_id, jugador_id)
  values (p_endpoint, p_p256dh, p_auth, camp, p_jugador)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth,
    campana_id = excluded.campana_id, jugador_id = excluded.jugador_id, master_user = null;
end;
$$;

create or replace function public.suscribir_push_master(p_campana text, p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  insert into public.suscripciones_push (endpoint, p256dh, auth, campana_id, master_user)
  values (p_endpoint, p_p256dh, p_auth, p_campana, auth.uid())
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth,
    campana_id = excluded.campana_id, master_user = excluded.master_user, jugador_id = null;
end;
$$;

-- Darse de baja: con el endpoint basta (solo lo conoce ese navegador).
create or replace function public.desuscribir_push(p_endpoint text)
returns void
language sql security definer set search_path = public
as $$ delete from public.suscripciones_push where endpoint = p_endpoint $$;

-- ------------------------------------------------------------------ avisar --
create or replace function public.avisar_push()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  url   text;
  clave text;
begin
  select decrypted_secret into url   from vault.decrypted_secrets where name = 'roleros_push_url';
  select decrypted_secret into clave from vault.decrypted_secrets where name = 'roleros_push_clave';
  if url is null or clave is null then
    return;
  end if;
  perform net.http_post(url := url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-roleros-clave', clave),
    timeout_milliseconds := 20000);
exception when others then
  null;
end;
$$;

create or replace function public.encolar_aviso(p_campana text, p_jugador text, p_master boolean, p_titulo text, p_cuerpo text, p_url text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.avisos_push (campana_id, jugador_id, al_master, titulo, cuerpo, url)
  values (p_campana, p_jugador, p_master, left(p_titulo, 120), left(p_cuerpo, 240), p_url);
$$;

-- Publicaciones: quién se entera de qué.
create or replace function public.publicacion_avisos()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_de_canal(new.canal_id);
  r     public.publicaciones;
  x     text;
  url_j text;
begin
  if tg_op = 'INSERT' then
    -- Petición de tirada: a quien tiene que tirar.
    if new.tipo = 'peticion' and new.para is not null then
      perform public.encolar_aviso(camp, new.para, false, '🎲 Te piden tirar ' || coalesce(new.habilidad, ''),
        nullif(new.texto, 'Tira.'), '#/j/' || new.para || '/cronica');

    -- Respuesta en un hilo: a los participantes (menos quien escribe) y, si es de un jugador, al máster.
    elsif new.responde_a is not null then
      select * into r from public.publicaciones where id = new.responde_a;
      for x in select unnest(public.participantes(r.id)) loop
        continue when x = new.jugador_id;
        perform public.encolar_aviso(camp, x, false, new.autor || ' en el hilo de ' || r.autor, left(new.texto, 160),
          '#/j/' || x || '/cronica/' || r.id);
      end loop;

    -- Hilo nuevo de un jugador.
    elsif new.jugador_id is not null then
      if new.destinatario is not null then
        perform public.encolar_aviso(camp, new.destinatario, false,
          new.autor || case when new.privado then ' te habla en privado' else ' quiere algo contigo' end,
          left(new.texto, 160), '#/j/' || new.destinatario || '/cronica/' || new.id);
      end if;
      if new.estado = 'pendiente' then
        perform public.encolar_aviso(camp, null, true, 'Te espera: ' || new.autor, left(new.texto, 160), '#/master/cronica/' || new.id);
      end if;
    end if;

  else -- UPDATE de la raíz de un hilo
    if new.responde_a is null and new.estado is distinct from old.estado then
      -- Ya han tirado todos (o un jugador ha respondido): le toca al máster.
      if new.estado = 'pendiente' and old.estado in ('espera', 'libre') then
        perform public.encolar_aviso(camp, null, true,
          case when old.estado = 'espera' then '🎲 Ya han tirado en el hilo de ' else 'Te espera el hilo de ' end || new.autor,
          left(new.texto, 160), '#/master/cronica/' || new.id);
      -- Resuelto: a los participantes.
      elsif new.estado in ('resuelta', 'rechazada') then
        for x in select unnest(public.participantes(new.id)) loop
          perform public.encolar_aviso(camp, x, false, 'El máster ha cerrado el hilo de ' || new.autor,
            coalesce(new.respuesta_dm, left(new.texto, 160)), '#/j/' || x || '/cronica/' || new.id);
        end loop;
      end if;
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists publicacion_avisos on public.publicaciones;
create trigger publicacion_avisos after insert or update of estado on public.publicaciones
  for each row execute function public.publicacion_avisos();

-- Misiones nuevas en el tablón: a todos los jugadores de la campaña.
create or replace function public.mision_avisos()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  j text;
begin
  if new.visible and (tg_op = 'INSERT' or not old.visible) then
    for j in select id from public.jugadores where campana_id = new.campana_id and activo loop
      perform public.encolar_aviso(new.campana_id, j, false, '📜 Nuevo encargo en el tablón', new.titulo, '#/j/' || j || '/tablon');
    end loop;
  end if;
  return null;
end;
$$;
drop trigger if exists mision_avisos on public.misiones;
create trigger mision_avisos after insert or update of visible on public.misiones
  for each row execute function public.mision_avisos();

-- Tras encolar, despierta a la función (una vez por sentencia).
create or replace function public.avisos_despertar()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.avisar_push();
  return null;
end;
$$;
drop trigger if exists avisos_despertar on public.avisos_push;
create trigger avisos_despertar after insert on public.avisos_push
  for each statement execute function public.avisos_despertar();

-- Cada minuto, por si algo se quedó sin mandar.
select cron.schedule('roleros-push', '* * * * *', $$select public.avisar_push() where exists (select 1 from public.avisos_push where enviado_at is null)$$);

-- --------------------------------------------------------------- permisos --
revoke execute on function public.avisar_push() from public, anon, authenticated;
revoke execute on function public.encolar_aviso(text, text, boolean, text, text, text) from public, anon, authenticated;
revoke execute on function public.suscribir_push(text, text, text, text) from public;
revoke execute on function public.desuscribir_push(text) from public;
revoke execute on function public.suscribir_push_master(text, text, text, text) from public, anon;
grant execute on function public.suscribir_push(text, text, text, text) to anon, authenticated;
grant execute on function public.desuscribir_push(text) to anon, authenticated;
grant execute on function public.suscribir_push_master(text, text, text, text) to authenticated;
