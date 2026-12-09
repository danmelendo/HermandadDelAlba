-- =============================================================================
-- Traer un actor de Foundry desde el despacho, sin descargar el JSON.
--
-- La app no puede hablar con Foundry (va por http, sin API y con usuario y
-- contraseña): el módulo (1.9.0) hace de puente.
--   · foundry_lista: los personajes y PNJ de cada Foundry (nombre, tipo,
--     carpeta), que sube el módulo al abrir el mundo y cuando cambian.
--   · foundry_traer: lo que pide el máster desde la ficha. El módulo lo mira
--     cada 5 s y contesta con el actor tal como lo lee la app (fuente(), con
--     los totales de Foundry); la app lo convierte con su conversor y lo guarda
--     con importar_foundry_master, igual que con el fichero.
-- Solo el máster de la campaña ve la lista y pide; cada Foundry, solo lo suyo.
-- =============================================================================

create table if not exists public.foundry_lista (
  conexion_id bigint not null references public.foundry_claves (id) on delete cascade,
  actor_id    text not null check (actor_id ~ '^[A-Za-z0-9]{1,32}$'),
  campana_id  text not null references public.campanas (id) on delete cascade,
  nombre      text not null,
  tipo        text not null,
  carpeta     text,
  de_jugador  boolean not null default false,
  primary key (conexion_id, actor_id)
);
alter table public.foundry_lista enable row level security;
drop policy if exists "master de campana" on public.foundry_lista;
create policy "master de campana" on public.foundry_lista for select to authenticated
  using (public.es_master_de(campana_id));

create table if not exists public.foundry_traer (
  id          bigserial primary key,
  conexion_id bigint not null references public.foundry_claves (id) on delete cascade,
  actor_id    text not null check (actor_id ~ '^[A-Za-z0-9]{1,32}$'),
  campana_id  text not null references public.campanas (id) on delete cascade,
  pedida_at   timestamptz not null default now(),
  actor       jsonb,        -- lo que contesta el módulo
  error       text,
  hecha_at    timestamptz
);
create index if not exists foundry_traer_pendientes on public.foundry_traer (conexion_id) where hecha_at is null;
alter table public.foundry_traer enable row level security;
drop policy if exists "master de campana" on public.foundry_traer;
create policy "master de campana" on public.foundry_traer for select to authenticated
  using (public.es_master_de(campana_id));

-- El módulo: la lista entera de su Foundry (lo que no viene, fuera).
create or replace function public.foundry_lista_actores(p_clave text, p_actores jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  con public.foundry_claves := public.foundry_conexion(p_clave);
  n integer;
begin
  if jsonb_typeof(p_actores) is distinct from 'array' or jsonb_array_length(p_actores) > 5000 then
    raise exception 'Lista de actores no válida';
  end if;
  delete from public.foundry_lista l
  where l.conexion_id = con.id
    and not exists (select 1 from jsonb_array_elements(p_actores) a where a ->> 'id' = l.actor_id);
  insert into public.foundry_lista (conexion_id, actor_id, campana_id, nombre, tipo, carpeta, de_jugador)
  select distinct on (a ->> 'id')
         con.id, a ->> 'id', con.campana_id, left(btrim(a ->> 'nombre'), 200), a ->> 'tipo',
         nullif(left(btrim(coalesce(a ->> 'carpeta', '')), 300), ''), coalesce((a -> 'jugador') = 'true'::jsonb, false)
  from jsonb_array_elements(p_actores) a
  where jsonb_typeof(a) = 'object'
    and (a ->> 'id') ~ '^[A-Za-z0-9]{1,32}$'
    and btrim(coalesce(a ->> 'nombre', '')) <> ''
    and (a ->> 'tipo') in ('character', 'npc')
  on conflict (conexion_id, actor_id) do update
    set campana_id = excluded.campana_id, nombre = excluded.nombre, tipo = excluded.tipo,
        carpeta = excluded.carpeta, de_jugador = excluded.de_jugador;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- El máster: pide un actor de la lista. Devuelve la petición (la misma si ya esperaba).
create or replace function public.pedir_actor_foundry(p_conexion bigint, p_actor text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  l public.foundry_lista;
  v_id bigint;
begin
  select * into l from public.foundry_lista where conexion_id = p_conexion and actor_id = p_actor;
  if l.actor_id is null then
    raise exception 'Ese actor no está en la lista de Foundry';
  end if;
  if not public.es_master_de(l.campana_id) then
    raise exception 'Solo el máster de la campaña';
  end if;
  select id into v_id from public.foundry_traer
  where conexion_id = p_conexion and actor_id = p_actor and hecha_at is null and pedida_at > now() - interval '1 hour';
  if v_id is not null then
    return v_id;
  end if;
  if (select count(*) from public.foundry_traer
      where conexion_id = p_conexion and hecha_at is null and pedida_at > now() - interval '1 hour') >= 10 then
    raise exception 'Hay demasiados actores esperando a Foundry';
  end if;
  insert into public.foundry_traer (conexion_id, actor_id, campana_id)
  values (p_conexion, p_actor, l.campana_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- El módulo: lo que espera (y fuera lo viejo: lo traído pesa, a la media hora; lo que nadie contestó, al día).
create or replace function public.foundry_por_traer(p_clave text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  con public.foundry_claves := public.foundry_conexion(p_clave);
begin
  delete from public.foundry_traer
  where conexion_id = con.id and (hecha_at < now() - interval '30 minutes' or pedida_at < now() - interval '1 day');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'actor', actor_id) order by id)
    from public.foundry_traer
    where conexion_id = con.id and hecha_at is null and pedida_at > now() - interval '1 hour'
  ), '[]'::jsonb);
end;
$$;

-- El módulo: la respuesta (el actor o por qué no).
create or replace function public.foundry_traido(p_clave text, p_id bigint, p_actor jsonb, p_error text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  con public.foundry_claves := public.foundry_conexion(p_clave);
  v_actor jsonb := p_actor;
  v_error text := nullif(left(btrim(coalesce(p_error, '')), 500), '');
begin
  if v_actor is not null and (jsonb_typeof(v_actor) <> 'object' or jsonb_typeof(v_actor -> 'system') is distinct from 'object') then
    v_actor := null;
    v_error := coalesce(v_error, 'Foundry no ha mandado un actor');
  elsif v_actor is not null and octet_length(v_actor::text) > 3000000 then
    v_actor := null;
    v_error := 'El actor es demasiado grande para traerlo así: usa el fichero';
  end if;
  if v_actor is null and v_error is null then
    v_error := 'Foundry no ha mandado nada';
  end if;
  update public.foundry_traer
  set actor = v_actor, error = case when v_actor is null then v_error end, hecha_at = now()
  where id = p_id and conexion_id = con.id and hecha_at is null;
end;
$$;

revoke all on function public.foundry_lista_actores(text, jsonb) from public;
revoke all on function public.pedir_actor_foundry(bigint, text) from public, anon;
revoke all on function public.foundry_por_traer(text) from public;
revoke all on function public.foundry_traido(text, bigint, jsonb, text) from public;
grant execute on function public.foundry_lista_actores(text, jsonb) to anon, authenticated;
grant execute on function public.pedir_actor_foundry(bigint, text) to authenticated;
grant execute on function public.foundry_por_traer(text) to anon, authenticated;
grant execute on function public.foundry_traido(text, bigint, jsonb, text) to anon, authenticated;
