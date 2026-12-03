-- =============================================================================
-- La Hermandad del Alba · con quién, hilos archivados y nombres de personaje
--
--   · `publicaciones.con`: los personajes con los que se abre un hilo (uno o
--     varios). Sustituye al tipo «Con otro personaje»: cualquier cosa (charla,
--     acción, comercio…) se puede hacer con otros. Son participantes del hilo.
--     `destinatario` sigue siendo el primero, por lo viejo y por Discord.
--   · get_cronica separa los hilos abiertos de los archivados (cerrados por el
--     máster: resuelta, rechazada o vista).
--   · get_personajes: id y nombre del personaje (no del jugador) de cada uno.
--   · pnjs: los PNJ de cada canal (tendero, posadero…); el jugador ve los visibles.
--   · El aviso de «te piden tirar» lleva al hilo: se tira dentro de él.
--
-- Va después de 20261211000000_foundry_objetos.sql. Idempotente.
-- =============================================================================

alter table public.publicaciones add column if not exists con text[] not null default '{}';
-- PNJ elegidos (su nombre al publicar: si el máster los borra, el hilo no cambia).
alter table public.publicaciones add column if not exists con_pnj text[] not null default '{}';

-- ------------------------------------------------------- PNJ de cada canal --
-- El tendero, el posadero, quien importe en ese lugar. El jugador solo ve los
-- visibles (por RPC) y puede dirigirse a ellos al publicar.
create table if not exists public.pnjs (
  id          bigserial primary key,
  canal_id    bigint not null references public.canales (id) on delete cascade,
  nombre      text not null check (char_length(btrim(nombre)) between 1 and 80),
  descripcion text check (char_length(descripcion) <= 300),
  visible     boolean not null default true,
  orden       int not null default 0,
  creado_at   timestamptz not null default now()
);
create index if not exists pnjs_por_canal on public.pnjs (canal_id, orden);
alter table public.pnjs enable row level security;
drop policy if exists "master de campana" on public.pnjs;
create policy "master de campana" on public.pnjs for all to authenticated
  using (public.es_master_de(public.campana_de_canal(canal_id)))
  with check (public.es_master_de(public.campana_de_canal(canal_id)));

-- Los PNJ visibles de los canales activos de una campaña.
create or replace function public.get_pnjs(p_campana text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'canal_id', n.canal_id, 'nombre', n.nombre, 'descripcion', n.descripcion)
                            order by n.canal_id, n.orden, n.id), '[]'::jsonb)
  from public.pnjs n join public.canales c on c.id = n.canal_id
  where n.visible and c.activo and c.campana_id = p_campana;
$$;
revoke execute on function public.get_pnjs(text) from public;
grant execute on function public.get_pnjs(text) to anon, authenticated;

-- Quién participa en un hilo (ids de jugador, sin repetir).
create or replace function public.participantes(p_raiz bigint)
returns text[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(distinct x) filter (where x is not null), '{}')
  from (
    select r.jugador_id as x from public.publicaciones r where r.id = p_raiz
    union all select r.destinatario from public.publicaciones r where r.id = p_raiz
    union all select unnest(r.con) from public.publicaciones r where r.id = p_raiz
    union all select unnest(r.implicados) from public.publicaciones r where r.id = p_raiz
    union all select h.jugador_id from public.publicaciones h where h.responde_a = p_raiz
  ) s;
$$;

-- Con quién va una publicación: `con` o, en las viejas, el destinatario.
create or replace function public.con_json(p public.publicaciones)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', u.x, 'nombre', public.nombre_pj(u.x)) order by u.o)
                   from unnest(case when cardinality(p.con) > 0 then p.con
                                    when p.destinatario is not null then array[p.destinatario]
                                    else '{}'::text[] end) with ordinality u(x, o)), '[]'::jsonb)
      || coalesce((select jsonb_agg(jsonb_build_object('id', null, 'nombre', u.x, 'pnj', true) order by u.o)
                   from unnest(p.con_pnj) with ordinality u(x, o)), '[]'::jsonb);
$$;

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
    'created_at', p.created_at, 'resuelta_at', p.resuelta_at
  );
$$;

-- --------------------------------------------------------------- publicar --
-- Igual que antes, pero con varios personajes (p_con). p_destinatario sigue
-- valiendo (Discord lo usa) y se suma a la lista.
drop function if exists public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean);
create or replace function public.publicar(
  p_jugador text, p_canal bigint, p_tipo text, p_texto text,
  p_destinatario text default null, p_que text default null, p_modo text default 'd20', p_extra int default 0,
  p_pide_master boolean default false, p_privado boolean default false, p_con text[] default null,
  p_pnjs bigint[] default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  txt   text := btrim(coalesce(p_texto, ''));
  tipo  text := case when p_tipo = 'prueba' then 'accion' else p_tipo end;
  lista text[];
  pnjs  text[];
  x     text;
  pide  boolean;
  nuevo bigint;
begin
  if not exists (select 1 from public.canales where id = p_canal and campana_id = camp and activo) then
    raise exception 'Canal desconocido';
  end if;
  if tipo not in ('pensamiento', 'charla', 'accion', 'entre_pj', 'comercio', 'trueque',
                  'entrenamiento', 'artesania', 'profesion', 'investigar') then
    raise exception 'Tipo de publicación desconocido';
  end if;
  if char_length(txt) not between 1 and 4000 then
    raise exception 'Cuéntalo en menos de 4000 caracteres';
  end if;

  -- Con quién: sin repetir, sin uno mismo, en el orden elegido.
  select coalesce(array_agg(y order by o), '{}') into lista
  from (select y, min(o) as o
        from unnest(array_remove(coalesce(p_con, '{}') || p_destinatario, null)) with ordinality u(y, o)
        where y <> p_jugador group by y) s;
  if tipo = 'pensamiento' then
    lista := '{}';
  end if;
  if cardinality(lista) > 8 then
    raise exception 'Como mucho, ocho personajes a la vez';
  end if;
  foreach x in array lista loop
    if not exists (select 1 from public.jugadores where id = x and activo and campana_id = camp) then
      raise exception 'Ese personaje no está en la campaña';
    end if;
  end loop;
  if tipo = 'entre_pj' and cardinality(lista) = 0 then
    raise exception 'Elige con quién';
  end if;

  -- PNJ: solo los visibles de este canal.
  if tipo <> 'pensamiento' and cardinality(coalesce(p_pnjs, '{}')) > 0 then
    if cardinality(p_pnjs) > 8 then
      raise exception 'Como mucho, ocho PNJ a la vez';
    end if;
    select coalesce(array_agg(n.nombre order by array_position(p_pnjs, n.id)), '{}') into pnjs
    from public.pnjs n where n.id = any (p_pnjs) and n.canal_id = p_canal and n.visible;
    if cardinality(pnjs) <> (select count(distinct y) from unnest(p_pnjs) y) then
      raise exception 'Ese PNJ no está aquí';
    end if;
  else
    pnjs := '{}';
  end if;

  -- Decide el máster: lo que no es hablar o pensar, le espera.
  pide := tipo not in ('pensamiento', 'charla');

  if pide and (select count(*) from public.publicaciones where jugador_id = p_jugador and estado in ('pendiente', 'espera')) >= 15 then
    raise exception 'Ya tienes 15 cosas esperando al máster';
  end if;
  if (select count(*) from public.publicaciones where jugador_id = p_jugador and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Demasiadas publicaciones seguidas: espera unos minutos';
  end if;

  insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, destinatario, con, con_pnj, privado, estado, origen)
  values (p_canal, p_jugador, left(public.nombre_pj(p_jugador), 80), tipo, txt, lista[1], lista, pnjs,
          coalesce(p_privado, false), case when pide then 'pendiente' else 'libre' end, 'web')
  returning id into nuevo;
  return nuevo;
end;
$$;
revoke execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean, text[], bigint[]) from public;
grant execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean, text[], bigint[]) to anon, authenticated;

-- ------------------------------------------------------------ get_cronica --
-- Abiertos (por defecto) o archivados: así los cerrados no se mezclan.
drop function if exists public.get_cronica(text, bigint, bigint);
create or replace function public.get_cronica(p_jugador text, p_canal bigint, p_antes bigint default null, p_archivados boolean default false)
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
      select public.publicacion_json(r, p_jugador) || jsonb_build_object(
        'respuestas', (select count(*) from public.publicaciones h where h.responde_a = r.id),
        'ultima_at', (select max(h.created_at) from public.publicaciones h where h.responde_a = r.id),
        'participantes', (select coalesce(jsonb_agg(jsonb_build_object('id', x, 'nombre', public.nombre_pj(x))), '[]')
                          from unnest(public.participantes(r.id)) x),
        'me_toca', exists (select 1 from public.publicaciones h
                           where h.responde_a = r.id and h.tipo = 'peticion' and h.para = p_jugador and h.tirada is null)
      ) as x
      from public.publicaciones r
      where r.canal_id = p_canal and r.responde_a is null
        and (r.estado in ('resuelta', 'rechazada', 'vista')) = coalesce(p_archivados, false)
        and (p_antes is null or r.id < p_antes)
        and (not r.privado or p_jugador = any (public.participantes(r.id)))
      order by r.id desc
      limit 60
    ) s
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.get_cronica(text, bigint, bigint, boolean) from public;
grant execute on function public.get_cronica(text, bigint, bigint, boolean) to anon, authenticated;

-- --------------------------------------------------------- get_personajes --
-- El nombre del personaje (el de la ficha) de cada jugador de una campaña.
-- Es el mismo que ya sale como autor en la crónica: no revela nada.
create or replace function public.get_personajes(p_campana text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'personaje', public.nombre_pj(j.id)) order by j.orden), '[]'::jsonb)
  from public.jugadores j
  where j.campana_id = p_campana;
$$;
revoke execute on function public.get_personajes(text) from public;
grant execute on function public.get_personajes(text) to anon, authenticated;

-- ------------------------------------------------------------------ push --
-- Hilo nuevo con otros: se avisa a cada uno (antes, solo al destinatario).
create or replace function public.publicacion_avisos()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_de_canal(new.canal_id);
  r     public.publicaciones;
  x     text;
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
        perform public.encolar_aviso(camp, x, false, new.autor || ' en el hilo de ' || r.autor, left(new.texto, 160),
          '#/j/' || x || '/cronica/' || r.id);
      end loop;

    -- Hilo nuevo de un jugador.
    elsif new.jugador_id is not null then
      for x in select distinct unnest(array_remove(new.con || new.destinatario, null)) loop
        continue when x = new.jugador_id;
        perform public.encolar_aviso(camp, x, false,
          new.autor || case when new.privado then ' te habla en privado' else ' quiere algo contigo' end,
          left(new.texto, 160), '#/j/' || x || '/cronica/' || new.id);
      end loop;
      if new.estado = 'pendiente' then
        perform public.encolar_aviso(camp, null, true, 'Te espera: ' || new.autor, left(new.texto, 160), '#/master/cronica/' || new.id);
      end if;
    end if;

  else -- UPDATE de la raíz de un hilo
    if new.responde_a is null and new.estado is distinct from old.estado then
      if new.estado = 'pendiente' and old.estado in ('espera', 'libre') then
        perform public.encolar_aviso(camp, null, true,
          case when old.estado = 'espera' then '🎲 Ya han tirado en el hilo de ' else 'Te espera el hilo de ' end || new.autor,
          left(new.texto, 160), '#/master/cronica/' || new.id);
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
