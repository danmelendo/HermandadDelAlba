-- =============================================================================
-- La Hermandad del Alba · ritmo: a quién se espera, plazo y órdenes permanentes
--
--   · `campanas.plazo_horas`: cuánto se espera a un PJ antes de que el máster
--     pueda seguir sin él (48 h de partida). Lo cambia el máster (poner_plazo).
--   · `espera_hilo(raiz)`: a quién espera un hilo abierto y desde cuándo:
--       - el máster, si está 'pendiente';
--       - un PJ con una tirada pedida sin tirar;
--       - en un hilo 'libre', cada PJ que no ha escrito desde que otro (o el
--         máster) le escribió después de su último mensaje. Los pensamientos no
--         cuentan ni para esperar ni como respuesta: no van dirigidos a nadie.
--     La dan get_hilo (en la raíz), mis_hilos (te_esperan_desde) y, al máster,
--     ritmo() y espera_hilo_master().
--   · `jugadores_visto`: la última vez que el jugador abrió la app (marcar_visto).
--   · `ordenes`: lo que el jugador quiere que haga su personaje si no llega a
--     tiempo («en combate me quedo atrás con el arco»). Las lee el máster.
--   · `tirar_por_jugador`: el máster tira una petición por el PJ (con su ficha)
--     cuando no llega; queda `tirada_por = 'master'`.
--   · `recordar_plazos()` (pg_cron, cada hora): a mitad de plazo, aviso push al
--     PJ al que se espera; vencido, aviso al máster. Una vez por espera.
--   El máster sigue decidiendo: nada avanza solo.
--
-- Va después de 20270105000000_reglas_compendio.sql. Idempotente.
-- Redefine get_hilo, mis_hilos y publicacion_json.
-- =============================================================================

alter table public.campanas add column if not exists plazo_horas int not null default 48;
do $$
begin
  alter table public.campanas add constraint campanas_plazo check (plazo_horas between 6 and 720);
exception when duplicate_object then null;
end $$;

alter table public.publicaciones add column if not exists tirada_por text;
do $$
begin
  alter table public.publicaciones add constraint publicaciones_tirada_por check (tirada_por in ('master'));
exception when duplicate_object then null;
end $$;

-- ------------------------------------------------------------ actividad --
create table if not exists public.jugadores_visto (
  jugador_id text primary key references public.jugadores (id) on delete cascade,
  visto_at   timestamptz not null default now()
);
alter table public.jugadores_visto enable row level security;
drop policy if exists "master de campana" on public.jugadores_visto;
create policy "master de campana" on public.jugadores_visto for select to authenticated
  using (public.es_master_de(public.campana_de(jugador_id)));

create or replace function public.marcar_visto(p_jugador text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.campana_asincrona(p_jugador);
  insert into public.jugadores_visto (jugador_id, visto_at) values (p_jugador, now())
  on conflict (jugador_id) do update set visto_at = now()
  where jugadores_visto.visto_at < now() - interval '5 minutes';
end;
$$;
revoke execute on function public.marcar_visto(text) from public;
grant execute on function public.marcar_visto(text) to anon, authenticated;

-- ---------------------------------------------------- órdenes permanentes --
create table if not exists public.ordenes (
  jugador_id text primary key references public.jugadores (id) on delete cascade,
  texto      text not null default '' check (char_length(texto) <= 2000),
  updated_at timestamptz not null default now()
);
alter table public.ordenes enable row level security;
drop policy if exists "master de campana" on public.ordenes;
create policy "master de campana" on public.ordenes for select to authenticated
  using (public.es_master_de(public.campana_de(jugador_id)));

create or replace function public.get_mis_ordenes(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.campana_asincrona(p_jugador);
  return (select jsonb_build_object('texto', o.texto, 'updated_at', o.updated_at) from public.ordenes o where o.jugador_id = p_jugador);
end;
$$;
revoke execute on function public.get_mis_ordenes(text) from public;
grant execute on function public.get_mis_ordenes(text) to anon, authenticated;

create or replace function public.poner_ordenes(p_jugador text, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  t text := btrim(coalesce(p_texto, ''));
begin
  perform public.campana_asincrona(p_jugador);
  if char_length(t) > 2000 then
    raise exception 'Como mucho, 2000 caracteres';
  end if;
  insert into public.ordenes (jugador_id, texto, updated_at) values (p_jugador, t, now())
  on conflict (jugador_id) do update set texto = excluded.texto, updated_at = now();
end;
$$;
revoke execute on function public.poner_ordenes(text, text) from public;
grant execute on function public.poner_ordenes(text, text) to anon, authenticated;

-- ---------------------------------------------------------------- plazo --
create or replace function public.poner_plazo(p_campana text, p_horas int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  if p_horas is null or p_horas not between 6 and 720 then
    raise exception 'El plazo va de 6 horas a 30 días';
  end if;
  update public.campanas set plazo_horas = p_horas where id = p_campana;
end;
$$;
revoke execute on function public.poner_plazo(text, int) from public;
grant execute on function public.poner_plazo(text, int) to authenticated;

-- ---------------------------------------------- a quién espera un hilo --
create or replace function public.espera_hilo(p_raiz bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  r      public.publicaciones;
  plazo  int;
  pjs    jsonb;
  master jsonb;
begin
  select * into r from public.publicaciones where id = p_raiz and responde_a is null;
  if not found or r.estado not in ('libre', 'pendiente', 'espera') then
    return null;
  end if;
  select c.plazo_horas into plazo from public.canales k join public.campanas c on c.id = k.campana_id where k.id = r.canal_id;

  -- Tiradas pedidas sin tirar.
  select coalesce(jsonb_agg(jsonb_build_object('id', h.para, 'nombre', public.nombre_pj(h.para), 'desde', h.created_at,
                                               'por', 'tirada', 'peticion', h.id) order by h.id), '[]'::jsonb)
  into pjs
  from public.publicaciones h
  where h.responde_a = r.id and h.tipo = 'peticion' and h.tirada is null and h.para is not null;

  if r.estado = 'pendiente' then
    -- Le toca al máster desde lo último de los jugadores (o la última tirada).
    master := jsonb_build_object('desde', (
      select max(greatest(x.created_at, coalesce(x.tirada_at, x.created_at)))
      from public.publicaciones x
      where (x.id = r.id or x.responde_a = r.id) and (x.origen <> 'master' or x.tirada_at is not null)));
  elsif r.estado = 'libre' then
    -- Cada participante: lo primero que otro le escribió después de su último mensaje.
    pjs := pjs || coalesce((
      select jsonb_agg(jsonb_build_object('id', s.x, 'nombre', public.nombre_pj(s.x), 'desde', s.desde, 'por', 'respuesta') order by s.desde)
      from (
        select p.x, (
          select min(y.created_at) from public.publicaciones y
          where (y.id = r.id or y.responde_a = r.id)
            and y.tipo not in ('peticion', 'pensamiento')
            and (y.origen = 'master' or y.jugador_id is distinct from p.x)
            and y.id > coalesce((select max(z.id) from public.publicaciones z
                                 where (z.id = r.id or z.responde_a = r.id) and z.jugador_id = p.x and z.origen <> 'master'
                                   and z.tipo <> 'pensamiento'), 0)
            -- a quien sumaron después, desde que lo sumaron
            and y.id >= coalesce((select max(w.id) from public.publicaciones w where w.responde_a = r.id and p.x = any (w.con)), 0)
        ) as desde
        from unnest(public.participantes(r.id)) p(x)
        join public.jugadores j on j.id = p.x and j.activo and not j.pnj
      ) s
      where s.desde is not null
        and not exists (select 1 from jsonb_array_elements(pjs) e where e ->> 'id' = s.x)
    ), '[]'::jsonb);
  end if;

  return jsonb_build_object('master', master, 'pj', pjs, 'plazo_horas', plazo);
end;
$$;
revoke execute on function public.espera_hilo(bigint) from public;

create or replace function public.espera_hilo_master(p_raiz bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.publicaciones r where r.id = p_raiz
                 and public.es_master_de(public.campana_de_canal(r.canal_id))) then
    raise exception 'Hilo desconocido';
  end if;
  return public.espera_hilo(p_raiz);
end;
$$;
revoke execute on function public.espera_hilo_master(bigint) from public;
grant execute on function public.espera_hilo_master(bigint) to authenticated;

-- ------------------------------------------- el máster tira por el PJ --
create or replace function public.tirar_por_jugador(p_id bigint)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  p public.publicaciones;
  t record;
begin
  select * into p from public.publicaciones where id = p_id for update;
  if not found or p.tipo <> 'peticion' or p.para is null
     or not public.es_master_de(public.campana_de_canal(p.canal_id)) then
    raise exception 'Petición desconocida';
  end if;
  if p.tirada is not null then
    raise exception 'Ya está tirada';
  end if;
  select * into t from public.hacer_tirada(p.para, p.que, p.modo, p.extra);
  update public.publicaciones set
    habilidad = t.nombre, dado = t.dado, bono = t.bono, dados = t.dados, tirada = t.total, tirada_at = now(), tirada_por = 'master',
    resolucion_a_discord = not p.privado and exists (select 1 from public.canales_discord where canal_id = p.canal_id)
  where id = p_id;
  if not exists (select 1 from public.publicaciones
                 where responde_a = p.responde_a and tipo = 'peticion' and tirada is null and id <> p_id) then
    update public.publicaciones set estado = 'pendiente' where id = p.responde_a and estado = 'espera';
  end if;
  return jsonb_build_object('habilidad', t.nombre, 'dado', t.dado, 'bono', t.bono, 'total', t.total);
end;
$$;
revoke execute on function public.tirar_por_jugador(bigint) from public;
grant execute on function public.tirar_por_jugador(bigint) to authenticated;

-- --------------------------------------------------- el ritmo, al máster --
create or replace function public.ritmo(p_campana text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  return jsonb_build_object(
    'plazo_horas', (select plazo_horas from public.campanas where id = p_campana),
    'hilos', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'canal_id', s.canal_id, 'autor', s.autor, 'texto', left(s.texto, 140),
                                          'estado', s.estado, 'privado', s.privado, 'espera', s.e,
                                          'master_dentro', exists (select 1 from public.publicaciones m where m.responde_a = s.id and m.origen = 'master')) order by s.id)
      from (
        select r.*, public.espera_hilo(r.id) as e
        from public.publicaciones r join public.canales c on c.id = r.canal_id and c.campana_id = p_campana and c.activo
        where r.responde_a is null and r.estado in ('libre', 'pendiente', 'espera')
      ) s
      where s.e ->> 'master' is not null or jsonb_array_length(s.e -> 'pj') > 0
    ), '[]'::jsonb),
    'jugadores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id, 'nombre', public.nombre_pj(j.id), 'jugador', j.nombre,
        'visto_at', (select visto_at from public.jugadores_visto v where v.jugador_id = j.id),
        'escrito_at', (select max(created_at) from public.publicaciones x where x.jugador_id = j.id and x.origen <> 'master'),
        'avisos', exists (select 1 from public.suscripciones_push s where s.jugador_id = j.id),
        'ordenes', (select nullif(o.texto, '') from public.ordenes o where o.jugador_id = j.id),
        'ordenes_at', (select o.updated_at from public.ordenes o where o.jugador_id = j.id)
      ) order by j.orden, j.id)
      from public.jugadores j
      where j.campana_id = p_campana and j.activo and not j.pnj
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.ritmo(text) from public;
grant execute on function public.ritmo(text) to authenticated;

-- --------------------------------------------------------- recordatorios --
create table if not exists public.recordatorios (
  id         bigint generated always as identity primary key,
  raiz_id    bigint not null references public.publicaciones (id) on delete cascade,
  jugador_id text not null,
  desde      timestamptz not null,
  tipo       text not null check (tipo in ('mitad', 'vencido')),
  enviado_at timestamptz not null default now()
);
create unique index if not exists recordatorios_una on public.recordatorios (raiz_id, jugador_id, desde, tipo);
alter table public.recordatorios enable row level security;

create or replace function public.recordar_plazos()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  h     record;
  e     jsonb;
  pj    jsonb;
  desde timestamptz;
  horas int;
  quedan int;
begin
  for h in
    select r.id, r.autor, c.campana_id,
           exists (select 1 from public.publicaciones m where m.responde_a = r.id and m.origen = 'master') as master_dentro
    from public.publicaciones r
    join public.canales c on c.id = r.canal_id and c.activo
    join public.campanas k on k.id = c.campana_id and k.asincrona
    where r.responde_a is null and r.estado in ('libre', 'pendiente', 'espera')
  loop
    e := public.espera_hilo(h.id);
    continue when e is null;
    horas := (e ->> 'plazo_horas')::int;
    for pj in select * from jsonb_array_elements(e -> 'pj') loop
      desde := (pj ->> 'desde')::timestamptz;
      -- Lo muy viejo no se recuerda (al estrenar esto había esperas de semanas).
      continue when desde < now() - interval '14 days';
      if now() - desde > make_interval(hours => horas) then
        insert into public.recordatorios (raiz_id, jugador_id, desde, tipo) values (h.id, pj ->> 'id', desde, 'vencido')
        on conflict do nothing;
        -- Al máster, solo si lleva el hilo o es una tirada (una charla entre PJ no le espera).
        if found and (h.master_dentro or pj ->> 'por' = 'tirada') then
          perform public.encolar_aviso(h.campana_id, null, true, '⌛ Plazo vencido: ' || (pj ->> 'nombre'),
            'En el hilo de ' || h.autor || case when pj ->> 'por' = 'tirada' then ' (una tirada)' else '' end
              || '. Puedes seguir sin él.',
            '#/master/cronica/' || h.id);
        end if;
      elsif now() - desde > make_interval(hours => horas / 2) then
        insert into public.recordatorios (raiz_id, jugador_id, desde, tipo) values (h.id, pj ->> 'id', desde, 'mitad')
        on conflict do nothing;
        if found then
          quedan := greatest(1, ceil(extract(epoch from (desde + make_interval(hours => horas) - now())) / 3600)::int);
          perform public.encolar_aviso(h.campana_id, pj ->> 'id', false, '⏳ Te esperan en el hilo de ' || h.autor,
            case when pj ->> 'por' = 'tirada' then 'Tienes una tirada pendiente. ' else '' end
              || 'Te quedan unas ' || quedan || ' horas; después, el máster puede seguir sin ti.',
            '#/j/' || (pj ->> 'id') || '/cronica/' || h.id);
        end if;
      end if;
    end loop;
  end loop;
end;
$$;
revoke execute on function public.recordar_plazos() from public;

select cron.schedule('hermandad-plazos', '17 * * * *', 'select public.recordar_plazos()');

-- --------------------------------------------- lo que ya existía, con más --
create or replace function public.publicacion_json(p publicaciones, p_jugador text)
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
    'habilidad', p.habilidad, 'que', p.que, 'modo', p.modo, 'dado', p.dado,
    'extra', p.extra, 'dados', to_jsonb(p.dados), 'tirada_por', p.tirada_por,
    -- Con ficha secreta (Roleros), el bonificador y el total solo los ve quien tiró, y si
    -- tiene revelado de dónde salen; los demás, el dado. tirada_oculta: tirada hecha, total oculto.
    'tirada', case when public.ve_tirada(p_jugador, case when p.tipo = 'peticion' then p.para else p.jugador_id end, p.que) then p.tirada end,
    'bono', case when public.ve_tirada(p_jugador, case when p.tipo = 'peticion' then p.para else p.jugador_id end, p.que) then p.bono end,
    'tirada_oculta', p.tirada is not null and not public.ve_tirada(p_jugador, case when p.tipo = 'peticion' then p.para else p.jugador_id end, p.que),
    -- La CD de una petición es secreta hasta que el máster cierra el hilo (o la enseña).
    'cd', case when p.tipo <> 'peticion' or p.cd_visible
                    or (select estado from public.publicaciones where id = p.responde_a) in ('resuelta', 'rechazada', 'vista')
               then p.cd end,
    'cd_visible', p.cd_visible,
    'privado', p.privado, 'estado', p.estado,
    'resultado', p.resultado, 'respuesta_dm', p.respuesta_dm, 'efectos', p.efectos, 'origen', p.origen,
    'created_at', p.created_at, 'resuelta_at', p.resuelta_at, 'editada_at', p.editada_at,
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

create or replace function public.get_hilo(p_jugador text, p_raiz bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  r    public.publicaciones;
begin
  select * into r from public.publicaciones where id = p_raiz and responde_a is null;
  if not found or public.campana_de_canal(r.canal_id) <> camp or not public.ve_hilo(p_jugador, r.id) then
    raise exception 'Hilo desconocido';
  end if;
  return jsonb_build_object(
    'raiz', public.publicacion_json(r, p_jugador) || jsonb_build_object(
      'participantes', (select coalesce(jsonb_agg(jsonb_build_object('id', x, 'nombre', public.nombre_pj(x))), '[]')
                        from unnest(public.participantes(r.id)) x),
      'espera', public.espera_hilo(r.id)),
    'respuestas', coalesce((select jsonb_agg(public.publicacion_json(h, p_jugador) order by h.id)
                            from public.publicaciones h where h.responde_a = r.id), '[]'::jsonb)
  );
end;
$$;

create or replace function public.mis_hilos(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'canal_id', s.canal_id, 'autor', s.autor, 'texto', left(s.texto, 120), 'estado', s.estado,
      'me_toca', s.me_toca, 'ultima_at', s.ultima_at, 'novedad_at', s.novedad_at, 'master_dentro', s.master_dentro, 'varios', s.varios,
      'te_esperan_desde', (select e ->> 'desde' from jsonb_array_elements(public.espera_hilo(s.id) -> 'pj') e where e ->> 'id' = p_jugador limit 1),
      -- Para pintarlo como fila (FilaHilo): tipo, color del autor, si es privado, cuántas respuestas y quién está.
      'tipo', s.tipo, 'privado', s.privado, 'created_at', s.created_at,
      'color', (select color from public.jugadores where id = s.jugador_id),
      'respuestas', (select count(*) from public.publicaciones h where h.responde_a = s.id),
      'participantes', (select coalesce(jsonb_agg(jsonb_build_object('id', x, 'nombre', public.nombre_pj(x))), '[]')
                        from unnest(public.participantes(s.id)) x)
    ) order by s.ultima_at desc)
    from (
      select r.id, r.canal_id, r.autor, r.texto, r.estado, r.tipo, r.privado, r.created_at, r.jugador_id,
        exists (select 1 from public.publicaciones h
                where h.responde_a = r.id and h.tipo = 'peticion' and h.para = p_jugador and h.tirada is null) as me_toca,
        greatest(r.created_at, (select max(h.created_at) from public.publicaciones h where h.responde_a = r.id)) as ultima_at,
        (select max(x.created_at) from public.publicaciones x
          where (x.id = r.id or x.responde_a = r.id) and x.jugador_id is distinct from p_jugador
            -- las peticiones a otros (escuchas a escondidas) no son novedad para ti
            and (x.tipo <> 'peticion' or x.para = p_jugador)) as novedad_at,
        exists (select 1 from public.publicaciones h where h.responde_a = r.id and h.origen = 'master') as master_dentro,
        cardinality(public.participantes(r.id)) > 1 as varios
      from public.publicaciones r
      join public.canales c on c.id = r.canal_id and c.campana_id = camp and c.activo
      where r.responde_a is null
        and r.estado in ('libre', 'pendiente', 'espera')
        and p_jugador = any (public.participantes(r.id))
    ) s
    -- Las charlas, solo si hay alguien más (no lo que uno habla o piensa solo).
    where s.estado <> 'libre' or (s.novedad_at is not null and s.ultima_at > now() - interval '14 days')
  ), '[]'::jsonb);
end;
$$;
