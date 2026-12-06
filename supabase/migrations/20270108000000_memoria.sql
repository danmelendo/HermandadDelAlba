-- =============================================================================
-- La Hermandad del Alba · memoria de la campaña
--
--   Jugando a ratos durante semanas, se olvida dónde se estaba y quién era quién.
--
--   · Escena del hilo (`hilos_estado`): dónde están, cuándo (día y hora de
--     juego), quién está, tiempo y luz, y «Hasta ahora…» (un resumen para
--     quien se lo perdió). La pone el máster (poner_estado_hilo) y el jugador la
--     lee con get_estado_hilo si ve el hilo. `resumen_hasta`: la última
--     publicación que cubría el resumen cuando se escribió.
--   · Quién es quién (`conocidos`): los PNJ que conoce el grupo, de toda la
--     campaña (los `pnjs` son los que hay en cada canal, para hablar con ellos).
--     Con retrato (`conocidos_retratos`, aparte para no cargarlos todos de golpe,
--     o el de su ficha si es un PNJ con ficha), quién es, dónde lo conocieron y
--     lo que se sabe. `para`: solo lo conocen esos PJ (vacío: todos).
--     Cada jugador deja su nota (`conocidos_notas`), que ve el resto del grupo.
--
-- Va después de 20270107000000_tiempo_libre.sql. Idempotente.
-- =============================================================================

-- ------------------------------------------------------ escena del hilo --
create table if not exists public.hilos_estado (
  raiz_id       bigint primary key references public.publicaciones (id) on delete cascade,
  lugar         text not null default '' check (char_length(lugar) <= 120),
  momento       text not null default '' check (char_length(momento) <= 120),
  presentes     text not null default '' check (char_length(presentes) <= 300),
  ambiente      text not null default '' check (char_length(ambiente) <= 200),
  resumen       text not null default '' check (char_length(resumen) <= 4000),
  resumen_at    timestamptz,
  resumen_hasta bigint,
  updated_at    timestamptz not null default now()
);
alter table public.hilos_estado enable row level security;
drop policy if exists "master de campana" on public.hilos_estado;
create policy "master de campana" on public.hilos_estado for select to authenticated
  using (public.es_master_de(public.campana_de_canal((select canal_id from public.publicaciones where id = raiz_id))));

create or replace function public.get_estado_hilo(p_jugador text, p_raiz bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  if not exists (select 1 from public.publicaciones r
                 where r.id = p_raiz and r.responde_a is null and public.campana_de_canal(r.canal_id) = camp)
     or not public.ve_hilo(p_jugador, p_raiz) then
    raise exception 'Hilo desconocido';
  end if;
  return (select to_jsonb(e) from public.hilos_estado e where e.raiz_id = p_raiz);
end;
$$;

-- Para el máster: la escena, la del último hilo del canal (para empezar desde
-- ahí) y cuántas respuestas hay desde el resumen.
create or replace function public.estado_hilo_master(p_raiz bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  r public.publicaciones;
  e public.hilos_estado;
begin
  select * into r from public.publicaciones where id = p_raiz and responde_a is null;
  if not found or not public.es_master_de(public.campana_de_canal(r.canal_id)) then
    raise exception 'Solo el máster';
  end if;
  select * into e from public.hilos_estado where raiz_id = p_raiz;
  return jsonb_build_object(
    'estado', case when e.raiz_id is not null then to_jsonb(e) end,
    'anterior', (select to_jsonb(x) from public.hilos_estado x join public.publicaciones p on p.id = x.raiz_id
                 where p.canal_id = r.canal_id and x.raiz_id <> p_raiz order by x.updated_at desc limit 1),
    'respuestas', (select count(*) from public.publicaciones where responde_a = p_raiz),
    'desde_resumen', (select count(*) from public.publicaciones
                      where responde_a = p_raiz and id > coalesce(e.resumen_hasta, 0)));
end;
$$;

create or replace function public.poner_estado_hilo(p_raiz bigint, p_lugar text, p_momento text, p_presentes text,
  p_ambiente text, p_resumen text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r     public.publicaciones;
  antes text;
  res   text := left(btrim(coalesce(p_resumen, '')), 4000);
  hasta bigint;
begin
  select * into r from public.publicaciones where id = p_raiz and responde_a is null;
  if not found or not public.es_master_de(public.campana_de_canal(r.canal_id)) then
    raise exception 'Solo el máster';
  end if;
  select resumen into antes from public.hilos_estado where raiz_id = p_raiz;
  select max(id) into hasta from public.publicaciones where id = p_raiz or responde_a = p_raiz;
  insert into public.hilos_estado (raiz_id, lugar, momento, presentes, ambiente, resumen, resumen_at, resumen_hasta)
  values (p_raiz, left(btrim(coalesce(p_lugar, '')), 120), left(btrim(coalesce(p_momento, '')), 120),
          left(btrim(coalesce(p_presentes, '')), 300), left(btrim(coalesce(p_ambiente, '')), 200), res,
          case when res <> '' then now() end, case when res <> '' then hasta end)
  on conflict (raiz_id) do update set
    lugar = excluded.lugar, momento = excluded.momento, presentes = excluded.presentes, ambiente = excluded.ambiente,
    resumen = excluded.resumen,
    resumen_at = case when excluded.resumen = '' then null
                      when excluded.resumen is distinct from antes then now() else hilos_estado.resumen_at end,
    resumen_hasta = case when excluded.resumen = '' then null
                         when excluded.resumen is distinct from antes then hasta else hilos_estado.resumen_hasta end,
    updated_at = now();
end;
$$;

-- ------------------------------------------------------- quién es quién --
create table if not exists public.conocidos (
  id          bigint generated always as identity primary key,
  campana_id  text not null references public.campanas (id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 80),
  quien       text not null default '' check (char_length(quien) <= 120),
  descripcion text not null default '' check (char_length(descripcion) <= 2000),
  donde       text not null default '' check (char_length(donde) <= 200),
  grupo       text not null default '' check (char_length(grupo) <= 60),
  visible     boolean not null default true,
  para        text[] not null default '{}',
  orden       int not null default 0,
  pnj_id      bigint references public.pnjs (id) on delete set null,
  jugador_id  text references public.jugadores (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists conocidos_campana on public.conocidos (campana_id, grupo, orden);

create table if not exists public.conocidos_retratos (
  conocido_id bigint primary key references public.conocidos (id) on delete cascade,
  imagen      text not null check (imagen ~ '^data:image/(jpeg|png|webp);base64,' and char_length(imagen) <= 400000)
);

create table if not exists public.conocidos_notas (
  conocido_id bigint not null references public.conocidos (id) on delete cascade,
  jugador_id  text not null references public.jugadores (id) on delete cascade,
  texto       text not null check (char_length(texto) between 1 and 1000),
  updated_at  timestamptz not null default now(),
  primary key (conocido_id, jugador_id)
);

alter table public.conocidos enable row level security;
alter table public.conocidos_retratos enable row level security;
alter table public.conocidos_notas enable row level security;
drop policy if exists "master de campana" on public.conocidos;
create policy "master de campana" on public.conocidos for select to authenticated
  using (public.es_master_de(campana_id));
drop policy if exists "master de campana" on public.conocidos_retratos;
create policy "master de campana" on public.conocidos_retratos for select to authenticated
  using (public.es_master_de((select campana_id from public.conocidos where id = conocido_id)));
drop policy if exists "master de campana" on public.conocidos_notas;
create policy "master de campana" on public.conocidos_notas for select to authenticated
  using (public.es_master_de((select campana_id from public.conocidos where id = conocido_id)));

-- ¿Lo conoce este PJ? Visible y para todos, o para él.
create or replace function public.ve_conocido(p_jugador text, c public.conocidos)
returns boolean
language sql stable
as $$ select c.visible and (cardinality(c.para) = 0 or p_jugador = any (c.para)) $$;

create or replace function public.notas_conocido(p_id bigint)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('jugador_id', n.jugador_id, 'nombre', public.nombre_pj(n.jugador_id),
                                               'color', j.color, 'texto', n.texto, 'updated_at', n.updated_at)
                            order by n.updated_at), '[]'::jsonb)
  from public.conocidos_notas n join public.jugadores j on j.id = n.jugador_id and j.activo
  where n.conocido_id = p_id
$$;
revoke execute on function public.notas_conocido(bigint) from public, anon, authenticated;

create or replace function public.get_conocidos(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'nombre', c.nombre, 'quien', c.quien, 'descripcion', c.descripcion, 'donde', c.donde,
      'grupo', c.grupo, 'orden', c.orden, 'jugador_id', c.jugador_id,
      'retrato', exists (select 1 from public.conocidos_retratos x where x.conocido_id = c.id),
      'solo', cardinality(c.para) > 0,
      'created_at', c.created_at, 'updated_at', c.updated_at,
      'notas', public.notas_conocido(c.id))
      order by c.grupo, c.orden, c.nombre)
    from public.conocidos c
    where c.campana_id = camp and public.ve_conocido(p_jugador, c)), '[]'::jsonb);
end;
$$;

create or replace function public.get_retrato_conocido(p_jugador text, p_id bigint)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return (select x.imagen from public.conocidos c join public.conocidos_retratos x on x.conocido_id = c.id
          where c.id = p_id and c.campana_id = camp and public.ve_conocido(p_jugador, c));
end;
$$;

-- Texto vacío: borra la nota.
create or replace function public.poner_nota_conocido(p_jugador text, p_id bigint, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  t    text := left(btrim(coalesce(p_texto, '')), 1000);
begin
  if not exists (select 1 from public.conocidos c where c.id = p_id and c.campana_id = camp and public.ve_conocido(p_jugador, c)) then
    raise exception 'No conoces a ese personaje';
  end if;
  if t = '' then
    delete from public.conocidos_notas where conocido_id = p_id and jugador_id = p_jugador;
  else
    insert into public.conocidos_notas (conocido_id, jugador_id, texto) values (p_id, p_jugador, t)
    on conflict (conocido_id, jugador_id) do update set texto = excluded.texto, updated_at = now();
  end if;
end;
$$;

-- Máster: todos, con sus notas, y los PNJ de los canales y con ficha que aún no están.
create or replace function public.conocidos_master(p_campana text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  return jsonb_build_object(
    'conocidos', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'retrato', exists (select 1 from public.conocidos_retratos x where x.conocido_id = c.id),
        'notas', public.notas_conocido(c.id)) order by c.grupo, c.orden, c.nombre)
      from public.conocidos c where c.campana_id = p_campana), '[]'::jsonb),
    'pnjs', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'descripcion', p.descripcion,
                                          'canal', k.nombre, 'jugador_id', p.jugador_id) order by k.orden, p.orden, p.nombre)
      from public.pnjs p join public.canales k on k.id = p.canal_id
      where k.campana_id = p_campana
        and not exists (select 1 from public.conocidos c where c.pnj_id = p.id)
        and not exists (select 1 from public.conocidos c where c.campana_id = p_campana and p.jugador_id is not null and c.jugador_id = p.jugador_id)), '[]'::jsonb),
    'fichas', coalesce((
      select jsonb_agg(jsonb_build_object('id', j.id, 'nombre', public.nombre_pj(j.id)) order by j.orden, j.nombre)
      from public.jugadores j
      where j.campana_id = p_campana and j.activo and coalesce(j.pnj, false)
        and not exists (select 1 from public.conocidos c where c.jugador_id = j.id)), '[]'::jsonb));
end;
$$;

-- p: { id?, nombre, quien, descripcion, donde, grupo, visible, para: [ids], orden, pnj_id, jugador_id }.
create or replace function public.guardar_conocido(p_campana text, p jsonb)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  nid  bigint := nullif(p ->> 'id', '')::bigint;
  v_para text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p -> 'para', '[]'::jsonb)) x
                           where exists (select 1 from public.jugadores j where j.id = x and j.campana_id = p_campana)), '{}');
  ficha text := nullif(p ->> 'jugador_id', '');
  pnj  bigint := nullif(p ->> 'pnj_id', '')::bigint;
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  if btrim(coalesce(p ->> 'nombre', '')) = '' then
    raise exception 'Ponle nombre';
  end if;
  if ficha is not null and not exists (select 1 from public.jugadores where id = ficha and campana_id = p_campana) then
    ficha := null;
  end if;
  if pnj is not null and not exists (select 1 from public.pnjs x join public.canales k on k.id = x.canal_id
                                     where x.id = pnj and k.campana_id = p_campana) then
    pnj := null;
  end if;
  if nid is null then
    insert into public.conocidos (campana_id, nombre, quien, descripcion, donde, grupo, visible, para, orden, pnj_id, jugador_id)
    values (p_campana, left(btrim(p ->> 'nombre'), 80), left(btrim(coalesce(p ->> 'quien', '')), 120),
            left(btrim(coalesce(p ->> 'descripcion', '')), 2000), left(btrim(coalesce(p ->> 'donde', '')), 200),
            left(btrim(coalesce(p ->> 'grupo', '')), 60), coalesce((p ->> 'visible')::boolean, true), v_para,
            coalesce((p ->> 'orden')::int, 0), pnj, ficha)
    returning id into nid;
  else
    update public.conocidos set
      nombre = left(btrim(p ->> 'nombre'), 80), quien = left(btrim(coalesce(p ->> 'quien', '')), 120),
      descripcion = left(btrim(coalesce(p ->> 'descripcion', '')), 2000), donde = left(btrim(coalesce(p ->> 'donde', '')), 200),
      grupo = left(btrim(coalesce(p ->> 'grupo', '')), 60), visible = coalesce((p ->> 'visible')::boolean, true),
      para = v_para, orden = coalesce((p ->> 'orden')::int, orden), pnj_id = pnj, jugador_id = ficha, updated_at = now()
    where id = nid and campana_id = p_campana;
    if not found then
      raise exception 'Ese personaje no existe';
    end if;
  end if;
  return nid;
end;
$$;

create or replace function public.borrar_conocido(p_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.es_master_de((select campana_id from public.conocidos where id = p_id)) then
    raise exception 'Solo el máster';
  end if;
  delete from public.conocidos where id = p_id;
end;
$$;

-- Imagen vacía: quita el retrato.
create or replace function public.poner_retrato_conocido(p_id bigint, p_imagen text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.es_master_de((select campana_id from public.conocidos where id = p_id)) then
    raise exception 'Solo el máster';
  end if;
  if coalesce(p_imagen, '') = '' then
    delete from public.conocidos_retratos where conocido_id = p_id;
  else
    if p_imagen !~ '^data:image/(jpeg|png|webp);base64,' or char_length(p_imagen) > 400000 then
      raise exception 'Imagen no válida o demasiado grande';
    end if;
    insert into public.conocidos_retratos (conocido_id, imagen) values (p_id, p_imagen)
    on conflict (conocido_id) do update set imagen = excluded.imagen;
  end if;
  update public.conocidos set updated_at = now() where id = p_id;
end;
$$;

-- ---------------------------------------------------------------- permisos --
revoke execute on function public.get_estado_hilo(text, bigint) from public;
revoke execute on function public.get_conocidos(text) from public;
revoke execute on function public.get_retrato_conocido(text, bigint) from public;
revoke execute on function public.poner_nota_conocido(text, bigint, text) from public;
grant execute on function public.get_estado_hilo(text, bigint) to anon, authenticated;
grant execute on function public.get_conocidos(text) to anon, authenticated;
grant execute on function public.get_retrato_conocido(text, bigint) to anon, authenticated;
grant execute on function public.poner_nota_conocido(text, bigint, text) to anon, authenticated;

revoke execute on function public.estado_hilo_master(bigint) from public, anon;
revoke execute on function public.poner_estado_hilo(bigint, text, text, text, text, text) from public, anon;
revoke execute on function public.conocidos_master(text) from public, anon;
revoke execute on function public.guardar_conocido(text, jsonb) from public, anon;
revoke execute on function public.borrar_conocido(bigint) from public, anon;
revoke execute on function public.poner_retrato_conocido(bigint, text) from public, anon;
grant execute on function public.estado_hilo_master(bigint) to authenticated;
grant execute on function public.poner_estado_hilo(bigint, text, text, text, text, text) to authenticated;
grant execute on function public.conocidos_master(text) to authenticated;
grant execute on function public.guardar_conocido(text, jsonb) to authenticated;
grant execute on function public.borrar_conocido(bigint) to authenticated;
grant execute on function public.poner_retrato_conocido(bigint, text) to authenticated;
