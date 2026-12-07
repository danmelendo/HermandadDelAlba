-- =============================================================================
-- Roleros · mesa asíncrona: crónica por canales, tablón de misiones,
--           puente con Discord y sincronización con Foundry (pf1)
--
--   · `campanas.asincrona`: la campaña juega por escrito. El jugador ve la
--     Crónica y el Tablón en vez de "Acciones", y su ficha ENTERA (es suya: la
--     trae de Foundry, no hay nada que revelar).
--   · `canales`: los de la campaña (lectura pública de los activos). Cada uno
--     puede ir atado a un canal de Discord en `canales_discord` (solo máster:
--     ahí vive la URL del webhook, que es un secreto).
--   · `publicaciones`: lo que se escribe en un canal, desde la web, desde el
--     biombo o leído de Discord. Las que piden máster quedan "pendientes" y se
--     resuelven con resolver_publicacion(), que mueve oro y objetos en una sola
--     transacción (también entre dos jugadores: comercio y trueque).
--   · `misiones`: el tablón. El jugador se apunta con apuntarse_mision().
--   · Discord: una Edge Function (`supabase/functions/discord`) manda lo nuevo
--     por webhook y lee los canales cada minuto. La llaman pg_cron y los
--     triggers, con la URL y la clave guardadas en Vault (nunca aquí).
--   · Foundry: el módulo `roleros-sync` (carpeta foundry/) sube las fichas y
--     recoge la `foundry_cola` (oro, PG y objetos que cambian en la web). Si
--     Foundry está apagado, la cola espera. Se identifica con una clave por
--     campaña, de la que aquí solo se guarda el sha256.
--
-- Sin trama: solo estructura. Idempotente.
-- =============================================================================

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ------------------------------------------------------------- campañas ----
alter table public.campanas add column if not exists asincrona boolean not null default false;

-- Ficha secreta (Roleros): el jugador solo conoce de su ficha lo que el máster le
-- revela con el ojo, también donde la ficha asoma fuera de ella: el nombre del PJ
-- en la crónica, el bonificador y el total de sus tiradas, las imágenes del
-- trasfondo. Sin ella, la ficha se ve entera. Al crear la columna, las campañas
-- que ya ocultaban la ficha (las no asíncronas) la siguen ocultando.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'campanas' and column_name = 'ficha_secreta') then
    alter table public.campanas add column ficha_secreta boolean not null default false;
    update public.campanas set ficha_secreta = not asincrona;
  end if;
end $$;

-- activa = false: así no sale en la portada de Roleros (que lista las activas).
-- Esta app no lo mira: su campaña es fija (src/lib/campana.ts).
insert into public.campanas (id, nombre, orden, asincrona, activa) values
  ('hermandad-del-alba', 'La Hermandad del Alba', 3, true, false)
on conflict (id) do update set asincrona = true;

-- ------------------------------------------------- másteres por campaña ----
-- El máster de la Hermandad no es el de Roleros. `masters` (es_master()) lo
-- puede todo en todas las campañas; `masters_campana` solo en la suya. Las
-- políticas de abajo SUMAN a las de Roleros (son permisivas): no les quitan nada.
create table if not exists public.masters_campana (
  user_id    uuid not null references auth.users (id) on delete cascade,
  campana_id text not null references public.campanas (id) on delete cascade,
  primary key (user_id, campana_id)
);
alter table public.masters_campana enable row level security;

create or replace function public.es_master_de(p_campana text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.es_master()
      or exists (select 1 from public.masters_campana where user_id = auth.uid() and campana_id = p_campana);
$$;

create or replace function public.campana_de(p_jugador text)
returns text
language sql stable security definer set search_path = public
as $$ select campana_id from public.jugadores where id = p_jugador $$;

-- ---------------------------------------------------------------- canales --
create table if not exists public.canales (
  id          bigserial primary key,
  campana_id  text not null references public.campanas (id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 60),
  descripcion text check (char_length(descripcion) <= 300),
  orden       int not null default 0,
  activo      boolean not null default true,
  tablon      boolean not null default false   -- aquí anuncia Discord las misiones
);
alter table public.canales enable row level security;
create index if not exists canales_por_campana on public.canales (campana_id, orden);

insert into public.canales (campana_id, nombre, descripcion, orden, tablon)
select 'hermandad-del-alba', x.nombre, x.descripcion, x.orden, x.tablon
from (values
  ('General',   'Lo que pasa en la sede y alrededores.', 1, false),
  ('Tablón',    'Misiones de la Hermandad.',             2, true),
  ('Mercado',   'Comercio, trueque y encargos.',         3, false)
) as x (nombre, descripcion, orden, tablon)
where not exists (select 1 from public.canales where campana_id = 'hermandad-del-alba');

create table if not exists public.canales_discord (
  canal_id       bigint primary key references public.canales (id) on delete cascade,
  channel_id     text not null unique check (channel_id ~ '^[0-9]{5,25}$'),
  guild_id       text,
  webhook_url    text,          -- lo crea la Edge Function la primera vez
  ultimo_mensaje text,          -- snowflake del último mensaje leído
  leido_at       timestamptz
);
alter table public.canales_discord enable row level security;

-- Gente que ha escrito en Discord, por campaña. El máster dice quién es quién.
create table if not exists public.discord_autores (
  discord_id text not null check (discord_id ~ '^[0-9]{5,25}$'),
  campana_id text not null references public.campanas (id) on delete cascade,
  nombre     text not null,
  jugador_id text unique references public.jugadores (id) on delete set null,
  visto_at   timestamptz not null default now(),
  primary key (discord_id, campana_id)
);
alter table public.discord_autores enable row level security;

-- Una sola ejecución de la Edge Function a la vez (la llaman el cron y los
-- triggers): la que no coge el cerrojo se va. Sin políticas: solo service_role.
create table if not exists public.discord_cerrojo (
  id    int primary key default 1 check (id = 1),
  hasta timestamptz not null default now() - interval '1 minute'
);
alter table public.discord_cerrojo enable row level security;
insert into public.discord_cerrojo (id) values (1) on conflict do nothing;

-- Mensajes nuestros que hay que borrar de Discord (publicación retirada).
create table if not exists public.discord_borrar (
  id         bigserial primary key,
  canal_id   bigint not null,
  message_id text not null
);
alter table public.discord_borrar enable row level security;

-- ----------------------------------------------------------- publicaciones --
create table if not exists public.publicaciones (
  id           bigserial primary key,
  canal_id     bigint not null references public.canales (id) on delete cascade,
  jugador_id   text references public.jugadores (id) on delete cascade,  -- null: máster o alguien de Discord sin vincular
  autor        text not null check (char_length(autor) between 1 and 80),
  tipo         text not null check (tipo in ('pensamiento', 'charla', 'accion', 'entre_pj', 'comercio', 'trueque',
                                             'prueba', 'entrenamiento', 'artesania', 'profesion', 'investigar', 'narracion')),
  texto        text not null check (char_length(texto) between 1 and 4000),
  destinatario text references public.jugadores (id) on delete set null,
  habilidad    text check (char_length(habilidad) <= 80),
  tirada       int  check (tirada between -50 and 200),
  privado      boolean not null default false,          -- solo lo ven su autor y el máster; no va a Discord
  estado       text not null default 'libre' check (estado in ('libre', 'pendiente', 'resuelta', 'rechazada')),
  resultado    text check (resultado in ('exito', 'parcial', 'fallo', 'sin_tirada')),
  respuesta_dm text check (char_length(respuesta_dm) <= 4000),
  efectos      jsonb not null default '[]'::jsonb,      -- lo que movió al resolverse, para pintarlo
  origen       text not null default 'web' check (origen in ('web', 'discord', 'master')),
  discord_id   text unique,                             -- su mensaje en Discord (leído o enviado)
  a_discord    boolean not null default false,          -- falta mandarla
  resolucion_a_discord boolean not null default false,  -- falta mandar la respuesta del máster
  created_at   timestamptz not null default now(),
  resuelta_at  timestamptz
);
alter table public.publicaciones enable row level security;
create index if not exists publicaciones_por_canal on public.publicaciones (canal_id, id desc);
create index if not exists publicaciones_pendientes on public.publicaciones (estado) where estado = 'pendiente';
create index if not exists publicaciones_a_discord on public.publicaciones (id) where a_discord or resolucion_a_discord;

-- ---------------------------------------------------------------- misiones --
create table if not exists public.misiones (
  id          bigserial primary key,
  campana_id  text not null references public.campanas (id) on delete cascade,
  titulo      text not null check (char_length(titulo) between 1 and 120),
  descripcion text check (char_length(descripcion) <= 4000),
  recompensa  text check (char_length(recompensa) <= 300),
  nivel       text check (char_length(nivel) <= 40),
  plazas      int  check (plazas between 1 and 20),
  estado      text not null default 'abierta' check (estado in ('abierta', 'en_curso', 'cumplida', 'fallida')),
  visible     boolean not null default false,
  orden       int not null default 0,
  discord_id  text,
  a_discord   boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table public.misiones enable row level security;
create index if not exists misiones_por_campana on public.misiones (campana_id, orden);

create table if not exists public.misiones_apuntados (
  mision_id  bigint not null references public.misiones (id) on delete cascade,
  jugador_id text not null references public.jugadores (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (mision_id, jugador_id)
);
alter table public.misiones_apuntados enable row level security;

-- ----------------------------------------------------------------- Foundry --
create table if not exists public.foundry_claves (
  campana_id text primary key references public.campanas (id) on delete cascade,
  hash       text not null check (hash ~ '^[0-9a-f]{64}$'),   -- sha256 de la clave; la clave no se guarda
  creada_at  timestamptz not null default now(),
  usada_at   timestamptz
);
alter table public.foundry_claves enable row level security;

-- Personajes que ha subido el módulo. El máster los ata a un jugador.
create table if not exists public.foundry_actores (
  actor_id   text primary key check (actor_id ~ '^[A-Za-z0-9]{1,32}$'),
  campana_id text not null references public.campanas (id) on delete cascade,
  nombre     text not null,
  jugador_id text unique references public.jugadores (id) on delete set null,
  visto_at   timestamptz not null default now()
);
alter table public.foundry_actores enable row level security;

-- Cambios de la web que Foundry tiene que aplicar cuando se encienda.
create table if not exists public.foundry_cola (
  id          bigserial primary key,
  jugador_id  text not null references public.jugadores (id) on delete cascade,
  actor_id    text not null,
  op          text not null check (op in ('oro', 'pg', 'crear_objeto', 'cambiar_objeto', 'borrar_objeto')),
  datos       jsonb not null default '{}'::jsonb,
  creada_at   timestamptz not null default now(),
  aplicada_at timestamptz,
  error       text
);
alter table public.foundry_cola enable row level security;
create index if not exists foundry_cola_pendiente on public.foundry_cola (id) where aplicada_at is null;

alter table public.inventario add column if not exists foundry_item_id text;
alter table public.fichas     add column if not exists foundry_at timestamptz;
create index if not exists inventario_foundry on public.inventario (jugador_id, foundry_item_id);

-- --------------------------------------------------------------- políticas --
drop policy if exists "leer canales activos" on public.canales;
create policy "leer canales activos" on public.canales
  for select to anon, authenticated using (activo or public.es_master());

create or replace function public.campana_de_canal(p_canal bigint)
returns text
language sql stable security definer set search_path = public
as $$ select campana_id from public.canales where id = p_canal $$;

create or replace function public.campana_de_mision(p_mision bigint)
returns text
language sql stable security definer set search_path = public
as $$ select campana_id from public.misiones where id = p_mision $$;

-- Cada tabla, con la expresión que dice de qué campaña es la fila.
do $$
declare
  t record;
begin
  for t in select * from (values
    ('canales',            'campana_id'),
    ('canales_discord',    'public.campana_de_canal(canal_id)'),
    ('discord_autores',    'campana_id'),
    ('publicaciones',      'public.campana_de_canal(canal_id)'),
    ('misiones',           'campana_id'),
    ('misiones_apuntados', 'public.campana_de_mision(mision_id)'),
    ('foundry_claves',     'campana_id'),
    ('foundry_actores',    'campana_id'),
    ('foundry_cola',       'public.campana_de(jugador_id)'),
    -- Tablas de Roleros: solo se AÑADE una política para el máster de la campaña.
    ('jugadores',          'campana_id'),
    ('fichas',             'public.campana_de(jugador_id)'),
    ('ficha_revelado',     'public.campana_de(jugador_id)'),
    ('inventario',         'public.campana_de(jugador_id)'),
    ('retratos',           'public.campana_de(jugador_id)'),
    ('cuestionario_preg',  'campana_id'),
    ('cuestionario_resp',  'public.campana_de(jugador_id)')
  ) as x (tabla, campana)
  loop
    execute format('drop policy if exists "master de campana" on public.%I', t.tabla);
    execute format('create policy "master de campana" on public.%I for all to authenticated
                    using (public.es_master_de(%s)) with check (public.es_master_de(%s))', t.tabla, t.campana, t.campana);
  end loop;
end $$;

-- discord_borrar solo lo usan los triggers y la Edge Function.
drop policy if exists "master todo" on public.discord_borrar;
create policy "master todo" on public.discord_borrar for all to authenticated
  using (public.es_master()) with check (public.es_master());

-- Las tablas nuevas ya no llevan el "master todo" global (lo cubre es_master_de).
do $$
declare t text;
begin
  foreach t in array array['canales', 'canales_discord', 'discord_autores', 'publicaciones',
                           'misiones', 'misiones_apuntados', 'foundry_claves', 'foundry_actores', 'foundry_cola']
  loop
    execute format('drop policy if exists "master todo" on public.%I', t);
  end loop;
end $$;

-- La campaña: el máster de campaña la ve y la cambia (no la crea ni la borra).
drop policy if exists "master de campana ve" on public.campanas;
create policy "master de campana ve" on public.campanas
  for select to authenticated using (public.es_master_de(id));
drop policy if exists "master de campana cambia" on public.campanas;
create policy "master de campana cambia" on public.campanas
  for update to authenticated using (public.es_master_de(id)) with check (public.es_master_de(id));

drop policy if exists "ver las suyas" on public.masters_campana;
create policy "ver las suyas" on public.masters_campana
  for select to authenticated using (user_id = auth.uid() or public.es_master());
drop policy if exists "master todo" on public.masters_campana;
create policy "master todo" on public.masters_campana for all to authenticated
  using (public.es_master()) with check (public.es_master());

-- ============================================================== utilidades ==

-- ---------------------------------------------------- ficha secreta ----
create or replace function public.ficha_secreta(p_jugador text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select c.ficha_secreta from public.jugadores j join public.campanas c on c.id = j.campana_id
                   where j.id = p_jugador), false)
$$;

-- ¿Conoce el jugador esa parte de su ficha? Sí si la ficha no es secreta, o si
-- tiene revelada la ruta o algo de lo que cuelga (revelar un padre revela lo de dentro).
create or replace function public.revelado(p_jugador text, p_ruta text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select not public.ficha_secreta(p_jugador)
      or exists (
        select 1 from public.ficha_revelado r
        where r.jugador_id = p_jugador
          and r.campo_path in (
            select array_to_string((string_to_array(p_ruta, '.'))[1:i], '.')
            from generate_series(1, cardinality(string_to_array(p_ruta, '.'))) i
          )
      )
$$;

-- De qué parte de la ficha sale el bonificador de una tirada (null: no sale de la ficha).
create or replace function public.ruta_tirada(p_que text)
returns text
language sql immutable set search_path = public
as $$
  select case
    when p_que like 'hab:%' then 'habilidades.' || substr(p_que, 5)
    when p_que like 'salv:%' then 'salvaciones.' || substr(p_que, 6)
    when p_que like 'car:%' then 'atributos.' || substr(p_que, 5)
    when p_que = 'ini' then 'combate.ini'
    when p_que = 'bmc' then 'combate.bmc'
  end
$$;

-- ¿Ve p_mira el bonificador y el total de una tirada de p_tirador? Con ficha
-- secreta, solo el propio tirador y si tiene revelado de dónde sale. (El máster
-- lee las publicaciones directamente: no pasa por aquí.)
create or replace function public.ve_tirada(p_mira text, p_tirador text, p_que text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_tirador is null
      or public.ruta_tirada(p_que) is null
      or not public.ficha_secreta(p_tirador)
      or (p_mira = p_tirador and public.revelado(p_tirador, public.ruta_tirada(p_que)))
$$;

-- Nombre del personaje (o, sin ficha, el del jugador). Con ficha secreta, el del
-- PJ solo cuando su nombre está revelado (los PNJ del máster, siempre).
create or replace function public.nombre_pj(p_jugador text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_jug  text;
  v_pj   text;
  v_pnj  boolean;
begin
  select j.nombre, nullif(btrim(f.datos ->> 'nombre'), ''), coalesce((to_jsonb(j) ->> 'pnj')::boolean, false)
    into v_jug, v_pj, v_pnj
  from public.jugadores j
  left join public.fichas f on f.jugador_id = j.id
  where j.id = p_jugador;
  if v_pnj or public.revelado(p_jugador, 'nombre') then
    return coalesce(v_pj, v_jug);
  end if;
  return v_jug;
end;
$$;

-- Despierta a la Edge Function de Discord. Sin URL o clave en Vault no hace nada,
-- y nunca tumba la escritura que la dispara.
create or replace function public.avisar_discord()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  url   text;
  clave text;
begin
  select decrypted_secret into url   from vault.decrypted_secrets where name = 'roleros_discord_url';
  select decrypted_secret into clave from vault.decrypted_secrets where name = 'roleros_discord_clave';
  if url is null or clave is null then
    return;
  end if;
  perform net.http_post(
    url := url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-roleros-clave', clave),
    timeout_milliseconds := 20000
  );
exception when others then
  null;
end;
$$;

-- ¿Viene la escritura del propio Foundry? Entonces no se devuelve a la cola.
create or replace function public.desde_foundry()
returns boolean
language sql stable
as $$ select coalesce(current_setting('roleros.desde_foundry', true), '') = 'si' $$;

create or replace function public.foundry_encolar(p_jugador text, p_op text, p_datos jsonb, p_reemplaza boolean default false)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  actor text;
begin
  if public.desde_foundry() then
    return;
  end if;
  select actor_id into actor from public.foundry_actores where jugador_id = p_jugador;
  if actor is null then
    return;
  end if;
  if p_reemplaza then
    delete from public.foundry_cola where jugador_id = p_jugador and op = p_op and aplicada_at is null;
  end if;
  insert into public.foundry_cola (jugador_id, actor_id, op, datos) values (p_jugador, actor, p_op, p_datos);
end;
$$;

-- ================================================================ triggers ==

-- Publicaciones: ¿van a Discord? (no las privadas, ni las que vienen de allí,
-- ni las de canales sin Discord). Al retirarlas, se borran también allí.
create or replace function public.publicacion_antes()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.a_discord := new.origen <> 'discord' and not new.privado
                     and exists (select 1 from public.canales_discord where canal_id = new.canal_id);
  end if;
  return new;
end;
$$;

create or replace function public.publicacion_despues()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.discord_id is not null and old.origen <> 'discord' then
      insert into public.discord_borrar (canal_id, message_id) values (old.canal_id, old.discord_id);
      perform public.avisar_discord();
    end if;
    return old;
  end if;
  if new.a_discord or new.resolucion_a_discord then
    perform public.avisar_discord();
  end if;
  return new;
end;
$$;

drop trigger if exists publicacion_antes on public.publicaciones;
create trigger publicacion_antes before insert on public.publicaciones
  for each row execute function public.publicacion_antes();
drop trigger if exists publicacion_despues on public.publicaciones;
create trigger publicacion_despues after insert or update of a_discord, resolucion_a_discord or delete on public.publicaciones
  for each row execute function public.publicacion_despues();

-- Misiones: cuando cambian (o cambia quién va), se actualiza su anuncio en Discord.
create or replace function public.mision_antes()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.a_discord := new.visible;
    return new;
  end if;
  -- La función de Discord apaga a_discord al terminar: eso no es un cambio nuevo.
  if old.a_discord and not new.a_discord then
    return new;
  end if;
  -- Visible, o ya anunciada (hay que quitar el anuncio): a Discord.
  if new.visible or new.discord_id is not null then
    new.a_discord := true;
  end if;
  return new;
end;
$$;

create or replace function public.mision_despues()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.a_discord then
    perform public.avisar_discord();
  end if;
  return new;
end;
$$;

drop trigger if exists mision_antes on public.misiones;
create trigger mision_antes before insert or update on public.misiones
  for each row execute function public.mision_antes();
drop trigger if exists mision_despues on public.misiones;
create trigger mision_despues after insert or update on public.misiones
  for each row execute function public.mision_despues();

create or replace function public.apuntados_cambian()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  update public.misiones set a_discord = true
  where id = coalesce(new.mision_id, old.mision_id) and (visible or discord_id is not null);
  return null;
end;
$$;
drop trigger if exists apuntados_cambian on public.misiones_apuntados;
create trigger apuntados_cambian after insert or delete on public.misiones_apuntados
  for each row execute function public.apuntados_cambian();

-- Oro → Foundry (se manda el total: aplicarlo dos veces da lo mismo).
create or replace function public.oro_a_foundry()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.oro is distinct from old.oro then
    perform public.foundry_encolar(new.id, 'oro', jsonb_build_object('total', new.oro), true);
  end if;
  return new;
end;
$$;
drop trigger if exists oro_a_foundry on public.jugadores;
create trigger oro_a_foundry after update of oro on public.jugadores
  for each row execute function public.oro_a_foundry();

-- PG actuales → Foundry (la mesa de combate los apunta con poner_pg).
create or replace function public.pg_a_foundry()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if (new.datos #> '{pg,actual}') is distinct from (old.datos #> '{pg,actual}')
     and jsonb_typeof(new.datos #> '{pg,actual}') = 'number' then
    perform public.foundry_encolar(new.jugador_id, 'pg', jsonb_build_object('actual', new.datos #> '{pg,actual}'), true);
  end if;
  return new;
end;
$$;
drop trigger if exists pg_a_foundry on public.fichas;
create trigger pg_a_foundry after update of datos on public.fichas
  for each row execute function public.pg_a_foundry();

-- Petate → Foundry. Lo oculto (visible = false) no existe para el jugador, así
-- que tampoco en su actor de Foundry.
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
        jsonb_build_object('inventario_id', new.id, 'item', new.item, 'cantidad', new.cantidad, 'notas', new.notas));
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
        jsonb_build_object('inventario_id', new.id, 'item', new.item, 'cantidad', new.cantidad, 'notas', new.notas));
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists inventario_a_foundry on public.inventario;
create trigger inventario_a_foundry before insert or update or delete on public.inventario
  for each row execute function public.inventario_a_foundry();

-- ====================================================== ficha (asíncronas) ==
-- Igual que antes, salvo que sin ficha secreta (las asíncronas, que la traen de
-- Foundry, y las de Roleros que la enseñan) el jugador la ve entera.
create or replace function public.get_ficha_revelada(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  d jsonb;
  r jsonb := '{}'::jsonb;
  p text[];
  v jsonb;
  i int;
begin
  if exists (
    select 1
    from public.cuestionario_preg q
    join public.jugadores j on j.id = p_jugador and j.campana_id = q.campana_id
    where q.activa
      and not exists (select 1 from public.cuestionario_resp c where c.jugador_id = p_jugador and c.pregunta_id = q.id)
  ) then
    return null;
  end if;

  select datos into d from public.fichas where jugador_id = p_jugador and asignada;
  if d is null then
    return null;
  end if;

  if exists (select 1 from public.jugadores j join public.campanas c on c.id = j.campana_id
             where j.id = p_jugador and j.activo and not c.ficha_secreta) then
    return d;
  end if;

  for p in
    select string_to_array(campo_path, '.') from public.ficha_revelado where jugador_id = p_jugador
    union all
    select array['pg']
  loop
    v := d #> p;
    continue when v is null;
    for i in 1 .. coalesce(array_length(p, 1), 0) - 1 loop
      if jsonb_typeof(r #> p[1:i]) is distinct from 'object' then
        r := jsonb_set(r, p[1:i], '{}'::jsonb, true);
      end if;
    end loop;
    r := jsonb_set(r, p, v, true);
  end loop;

  return r;
end;
$$;

-- ================================================================= jugador ==

-- Campaña asíncrona del jugador (o error).
create or replace function public.campana_asincrona(p_jugador text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text;
begin
  select j.campana_id into camp
  from public.jugadores j join public.campanas c on c.id = j.campana_id
  where j.id = p_jugador and j.activo and c.asincrona;
  if camp is null then
    raise exception 'Esta campaña no juega por escrito';
  end if;
  return camp;
end;
$$;

-- Las 60 publicaciones anteriores a p_antes (o las últimas) de un canal.
-- Las privadas de otros no salen.
create or replace function public.get_cronica(p_jugador text, p_canal bigint, p_antes bigint default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  if not exists (select 1 from public.canales where id = p_canal and campana_id = camp and activo) then
    raise exception 'Canal desconocido';
  end if;
  return coalesce((
    select jsonb_agg(x order by (x ->> 'id')::bigint)
    from (
      select jsonb_build_object(
        'id', p.id, 'canal_id', p.canal_id, 'jugador_id', p.jugador_id, 'autor', p.autor, 'color', j.color,
        'tipo', p.tipo, 'texto', p.texto, 'destinatario', p.destinatario,
        'destinatario_nombre', case when p.destinatario is not null then public.nombre_pj(p.destinatario) end,
        'habilidad', p.habilidad, 'tirada', p.tirada, 'privado', p.privado, 'estado', p.estado,
        'resultado', p.resultado, 'respuesta_dm', p.respuesta_dm, 'efectos', p.efectos, 'origen', p.origen,
        'created_at', p.created_at, 'resuelta_at', p.resuelta_at
      ) as x
      from public.publicaciones p
      left join public.jugadores j on j.id = p.jugador_id
      where p.canal_id = p_canal
        and (p_antes is null or p.id < p_antes)
        and (not p.privado or p.jugador_id = p_jugador)
      order by p.id desc
      limit 60
    ) s
  ), '[]'::jsonb);
end;
$$;

-- Para el punto de "el máster te ha contestado".
create or replace function public.ultima_resolucion(p_jugador text)
returns timestamptz
language sql stable security definer set search_path = public
as $$
  select max(resuelta_at) from public.publicaciones
  where (jugador_id = p_jugador or destinatario = p_jugador) and resuelta_at is not null;
$$;

create or replace function public.publicar(
  p_jugador text, p_canal bigint, p_tipo text, p_texto text,
  p_destinatario text default null, p_habilidad text default null, p_tirada int default null,
  p_pide_master boolean default false, p_privado boolean default false
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  txt   text := btrim(coalesce(p_texto, ''));
  pide  boolean;
  nuevo bigint;
begin
  if not exists (select 1 from public.canales where id = p_canal and campana_id = camp and activo) then
    raise exception 'Canal desconocido';
  end if;
  if p_tipo not in ('pensamiento', 'charla', 'accion', 'entre_pj', 'comercio', 'trueque',
                    'prueba', 'entrenamiento', 'artesania', 'profesion', 'investigar') then
    raise exception 'Tipo de publicación desconocido';
  end if;
  if char_length(txt) not between 1 and 4000 then
    raise exception 'Cuéntalo en menos de 4000 caracteres';
  end if;
  if p_tipo in ('entre_pj', 'trueque') then
    if p_destinatario is null then
      raise exception 'Elige con quién';
    end if;
  end if;
  if p_destinatario is not null and (p_destinatario = p_jugador or not exists (
       select 1 from public.jugadores where id = p_destinatario and activo and campana_id = camp)) then
    raise exception 'Ese personaje no está en la campaña';
  end if;
  if p_tirada is not null and p_tirada not between -50 and 200 then
    raise exception 'Tirada fuera de rango';
  end if;

  -- Unos tipos siempre los resuelve el máster; otros, nunca; el resto, si lo pide.
  pide := case
    when p_tipo in ('comercio', 'trueque', 'prueba', 'entrenamiento', 'artesania', 'profesion', 'investigar') then true
    when p_tipo in ('pensamiento', 'charla') then false
    else coalesce(p_pide_master, false)
  end;

  if pide and (select count(*) from public.publicaciones where jugador_id = p_jugador and estado = 'pendiente') >= 15 then
    raise exception 'Ya tienes 15 cosas esperando al máster';
  end if;
  if (select count(*) from public.publicaciones where jugador_id = p_jugador and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Demasiadas publicaciones seguidas: espera unos minutos';
  end if;

  insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, destinatario, habilidad, tirada, privado, estado, origen)
  values (p_canal, p_jugador, left(public.nombre_pj(p_jugador), 80), p_tipo, txt, p_destinatario,
          nullif(btrim(coalesce(p_habilidad, '')), ''), p_tirada, coalesce(p_privado, false),
          case when pide then 'pendiente' else 'libre' end, 'web')
  returning id into nuevo;
  return nuevo;
end;
$$;

-- Lo propio, mientras el máster no lo haya resuelto. En Discord se borra también.
create or replace function public.retirar_publicacion(p_jugador text, p_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.publicaciones
  where id = p_id and jugador_id = p_jugador and estado in ('libre', 'pendiente');
  if not found then
    raise exception 'Eso ya no se puede retirar';
  end if;
end;
$$;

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

-- Ficha desde el JSON que exporta Foundry (lo convierte el navegador). Solo en
-- campañas asíncronas, y solo si el personaje no está ya atado al módulo (que
-- entonces manda él). Reemplaza los objetos que vinieron de Foundry.
create or replace function public.importar_foundry(p_jugador text, p_ficha jsonb, p_oro numeric, p_objetos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  o jsonb;
begin
  perform public.campana_asincrona(p_jugador);
  if exists (select 1 from public.foundry_actores where jugador_id = p_jugador) then
    raise exception 'Tu ficha ya se sincroniza sola con Foundry';
  end if;
  -- Con ficha secreta (Roleros) la ficha la lleva el máster: el jugador no la sustituye.
  if public.ficha_secreta(p_jugador) then
    raise exception 'Tu ficha la lleva el máster';
  end if;
  if jsonb_typeof(p_ficha) <> 'object' or pg_column_size(p_ficha) > 300000 then
    raise exception 'Ficha no válida';
  end if;
  if jsonb_typeof(coalesce(p_objetos, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_objetos, '[]'::jsonb)) > 500 then
    raise exception 'Objetos no válidos';
  end if;
  if p_oro is not null and p_oro not between 0 and 100000000 then
    raise exception 'Oro no válido';
  end if;

  perform set_config('roleros.desde_foundry', 'si', true);

  insert into public.fichas (jugador_id, datos, asignada, foundry_at)
  values (p_jugador, p_ficha, true, now())
  on conflict (jugador_id) do update
    set datos = public.fichas.datos || excluded.datos, asignada = true, foundry_at = now(), updated_at = now();

  if p_oro is not null then
    update public.jugadores set oro = p_oro where id = p_jugador;
  end if;

  -- p_objetos null: el petate no se toca (solo la ficha y, si viene, el oro).
  if p_objetos is null then
    return;
  end if;
  delete from public.inventario where jugador_id = p_jugador and foundry_item_id is not null;
  for o in select * from jsonb_array_elements(p_objetos) loop
    continue when btrim(coalesce(o ->> 'item', '')) = '';
    insert into public.inventario (jugador_id, item, cantidad, notas, visible, foundry_item_id)
    values (p_jugador, left(btrim(o ->> 'item'), 200), greatest(coalesce((o ->> 'cantidad')::int, 1), 1),
            nullif(left(btrim(coalesce(o ->> 'notas', '')), 500), ''), true,
            coalesce(nullif(o ->> 'id', ''), 'json-' || gen_random_uuid()::text));
  end loop;
end;
$$;

-- ================================================================== máster ==

-- p_efectos: [{ "jugador": "ana", "oro": -10,
--               "objetos":   [{ "item": "Cuerda", "cantidad": 1, "notas": "" }],
--               "traspasos": [{ "inventario_id": 12, "cantidad": 1 }] }]
-- objetos = los que RECIBE de fuera; traspasos = los que RECIBE del petate de la
-- otra parte (autor o destinatario). Todo en una transacción.
create or replace function public.resolver_publicacion(
  p_id bigint, p_estado text, p_resultado text, p_respuesta text, p_efectos jsonb default '[]'::jsonb
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p       public.publicaciones;
  partes  text[];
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
  if p_estado not in ('resuelta', 'rechazada') then
    raise exception 'Estado no válido';
  end if;
  if p_resultado is not null and p_resultado not in ('exito', 'parcial', 'fallo', 'sin_tirada') then
    raise exception 'Resultado no válido';
  end if;

  select * into p from public.publicaciones where id = p_id for update;
  if not found or not public.es_master_de(public.campana_de_canal(p.canal_id)) then
    raise exception 'Publicación desconocida';
  end if;
  if p.estado not in ('libre', 'pendiente') then
    raise exception 'Eso ya estaba resuelto';
  end if;
  partes := array_remove(array[p.jugador_id, p.destinatario], null);

  if p_estado = 'resuelta' then
    for e in select * from jsonb_array_elements(coalesce(p_efectos, '[]'::jsonb)) loop
      quien := e ->> 'jugador';
      if quien is null or not quien = any (partes) then
        raise exception 'Los efectos son solo para el autor o el destinatario';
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
        insert into public.inventario (jugador_id, item, cantidad, notas, visible)
        values (quien, btrim(o ->> 'item'), cant, nullif(btrim(coalesce(o ->> 'notas', '')), ''), true);
        recibe := recibe || jsonb_build_array(jsonb_build_object('item', btrim(o ->> 'item'), 'cantidad', cant));
      end loop;

      for t in select * from jsonb_array_elements(coalesce(e -> 'traspasos', '[]'::jsonb)) loop
        select * into inv from public.inventario where id = (t ->> 'inventario_id')::bigint for update;
        if not found or inv.jugador_id = quien or not inv.jugador_id = any (partes) then
          raise exception 'Ese objeto no es de la otra parte';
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
        insert into public.inventario (jugador_id, item, cantidad, notas, visible)
        values (quien, inv.item, cant, inv.notas, true);
        recibe := recibe || jsonb_build_array(jsonb_build_object('item', inv.item, 'cantidad', cant, 'de', public.nombre_pj(inv.jugador_id)));
      end loop;

      if delta <> 0 or jsonb_array_length(recibe) > 0 then
        resumen := resumen || jsonb_build_array(jsonb_build_object(
          'jugador', quien, 'nombre', public.nombre_pj(quien), 'oro', nullif(delta, 0), 'recibe', recibe));
      end if;
    end loop;
  end if;

  update public.publicaciones set
    estado       = p_estado,
    resultado    = case when p_estado = 'resuelta' then p_resultado end,
    respuesta_dm = nullif(btrim(coalesce(p_respuesta, '')), ''),
    efectos      = resumen,
    resuelta_at  = now(),
    resolucion_a_discord = not p.privado and exists (select 1 from public.canales_discord where canal_id = p.canal_id)
  where id = p_id;
end;
$$;

-- ================================================================= Foundry ==

create or replace function public.foundry_campana(p_clave text)
returns text
language plpgsql security definer set search_path = public, extensions
as $$
declare
  camp text;
begin
  select campana_id into camp from public.foundry_claves
  where hash = encode(digest(coalesce(p_clave, ''), 'sha256'), 'hex');
  if camp is null then
    raise exception 'Clave de Foundry no válida';
  end if;
  update public.foundry_claves set usada_at = now() where campana_id = camp;
  return camp;
end;
$$;

create or replace function public.foundry_pendientes(p_clave text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'actor', c.actor_id, 'op', c.op, 'datos', c.datos) order by c.id)
    from public.foundry_cola c
    join public.jugadores j on j.id = c.jugador_id and j.campana_id = camp
    where c.aplicada_at is null and c.error is null
  ), '[]'::jsonb);
end;
$$;

-- p_item_id: el id del objeto que Foundry acaba de crear (crear_objeto).
create or replace function public.foundry_hecho(p_clave text, p_id bigint, p_error text default null, p_item_id text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
  c    public.foundry_cola;
begin
  select q.* into c from public.foundry_cola q
  join public.jugadores j on j.id = q.jugador_id and j.campana_id = camp
  where q.id = p_id for update of q;
  if not found then
    return;
  end if;

  if p_error is not null then
    update public.foundry_cola set error = left(p_error, 500) where id = p_id;
    return;
  end if;

  perform set_config('roleros.desde_foundry', 'si', true);
  update public.foundry_cola set aplicada_at = now() where id = p_id;
  if c.op = 'crear_objeto' and p_item_id is not null then
    update public.inventario set foundry_item_id = left(p_item_id, 80)
    where id = (c.datos ->> 'inventario_id')::bigint and jugador_id = c.jugador_id;
  end if;
end;
$$;

-- El módulo sube un personaje ya convertido al formato de la ficha.
-- Devuelve 'sin_vincular' (el máster aún no le ha dicho de quién es), 'espera'
-- (hay cambios de la web por aplicar: primero la cola) u 'ok'.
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
    set datos = public.fichas.datos || excluded.datos,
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

  return 'ok';
end;
$$;

-- ================================================================ pg_cron ==
-- Cada minuto: Discord (manda lo pendiente y lee los canales). Sin secretos en
-- Vault, avisar_discord() no hace nada.
select cron.schedule('roleros-discord', '* * * * *', $$select public.avisar_discord()$$);

-- ================================================================ permisos ==
do $$
declare f text;
begin
  foreach f in array array[
    'public.nombre_pj(text)', 'public.ficha_secreta(text)', 'public.revelado(text, text)', 'public.ruta_tirada(text)',
    'public.ve_tirada(text, text, text)', 'public.avisar_discord()', 'public.foundry_encolar(text, text, jsonb, boolean)',
    'public.campana_asincrona(text)', 'public.foundry_campana(text)',
    'public.get_cronica(text, bigint, bigint)', 'public.ultima_resolucion(text)',
    'public.publicar(text, bigint, text, text, text, text, int, boolean, boolean)',
    'public.retirar_publicacion(text, bigint)', 'public.get_tablero(text)',
    'public.apuntarse_mision(text, bigint, boolean)', 'public.importar_foundry(text, jsonb, numeric, jsonb)',
    'public.resolver_publicacion(bigint, text, text, text, jsonb)',
    'public.foundry_pendientes(text)', 'public.foundry_hecho(text, bigint, text, text)',
    'public.foundry_subir(text, text, text, jsonb, numeric, jsonb)', 'public.get_ficha_revelada(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;

  -- El jugador (anon) y el módulo de Foundry (anon + clave).
  foreach f in array array[
    'public.get_cronica(text, bigint, bigint)', 'public.ultima_resolucion(text)',
    'public.publicar(text, bigint, text, text, text, text, int, boolean, boolean)',
    'public.retirar_publicacion(text, bigint)', 'public.get_tablero(text)',
    'public.apuntarse_mision(text, bigint, boolean)', 'public.importar_foundry(text, jsonb, numeric, jsonb)',
    'public.foundry_pendientes(text)', 'public.foundry_hecho(text, bigint, text, text)',
    'public.foundry_subir(text, text, text, jsonb, numeric, jsonb)', 'public.get_ficha_revelada(text)'
  ] loop
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;

  execute 'grant execute on function public.resolver_publicacion(bigint, text, text, text, jsonb) to authenticated';
end $$;

-- es_master_de: la usan las políticas y la app (¿soy máster de esta campaña?).
revoke execute on function public.es_master_de(text) from public, anon;
grant execute on function public.es_master_de(text) to authenticated;
