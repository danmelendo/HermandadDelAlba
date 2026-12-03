-- =============================================================================
-- La Hermandad del Alba · decide el máster
--
--   · Todo lo que no es hablar o pensar le llega al máster (también lo que pasa
--     entre jugadores): es él quien decide si interviene. Deshace la prueba de
--     «lo de entre jugadores no espera al máster» y su llamar_master.
--   · Pero al jugador no se le pone «Espera al máster» en una conversación
--     mientras el máster no haya intervenido: `master_dentro` en la raíz de cada
--     hilo (publicacion_json) y en mis_hilos (con `varios`: si es de más de un jugador).
--
-- Va después de 20261215000000_tablon_foundry.sql. Idempotente.
-- =============================================================================

drop function if exists public.llamar_master(text, bigint, text);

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
    'master_dentro', case when p.responde_a is null then exists (select 1 from public.publicaciones h where h.responde_a = p.id and h.origen = 'master') end
  );
$$;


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
      'me_toca', s.me_toca, 'ultima_at', s.ultima_at, 'novedad_at', s.novedad_at, 'master_dentro', s.master_dentro, 'varios', s.varios
    ) order by s.ultima_at desc)
    from (
      select r.id, r.canal_id, r.autor, r.texto, r.estado,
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
