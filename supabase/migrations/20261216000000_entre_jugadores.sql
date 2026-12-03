-- =============================================================================
-- La Hermandad del Alba · lo que pasa entre jugadores no espera al máster
--
--   · Un hilo abierto con otros personajes (y ningún PNJ) queda libre, sea del
--     tipo que sea: es de los jugadores. No sale «Espera al máster» ni entra en
--     su cola. Con un PNJ, o a solas, sigue esperándole (los PNJ los lleva él).
--   · El máster entra cuando quiere (pide una tirada, contesta) y desde ahí el
--     hilo es suyo, como siempre.
--   · Los jugadores le llaman cuando lo necesitan: llamar_master (el botón
--     «Llamar al máster» del hilo) o una respuesta que sea una intención.
--
-- Va después de 20261215000000_tablon_foundry.sql. Idempotente.
-- =============================================================================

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

  -- Decide el máster: lo que no es hablar o pensar, le espera. Salvo entre
  -- jugadores (con otros PJ y ningún PNJ): eso es de ellos hasta que el máster
  -- entra o le llaman (llamar_master, o una respuesta que sea una intención).
  pide := tipo not in ('pensamiento', 'charla')
          and not (cardinality(lista) > 0 and cardinality(pnjs) = 0);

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

-- Llamar al máster a un hilo libre (lo usa quien participa en él).
create or replace function public.llamar_master(p_jugador text, p_raiz bigint, p_motivo text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  r    public.publicaciones;
  txt  text := btrim(coalesce(p_motivo, ''));
begin
  select * into r from public.publicaciones where id = p_raiz and responde_a is null for update;
  if not found or public.campana_de_canal(r.canal_id) <> camp or not p_jugador = any (public.participantes(r.id)) then
    raise exception 'Hilo desconocido';
  end if;
  if r.estado <> 'libre' then
    return; -- ya lo lleva (o lo ha cerrado) el máster
  end if;
  if char_length(txt) > 1000 then
    raise exception 'Cuéntalo en menos de 1000 caracteres';
  end if;
  if txt <> '' then
    insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, responde_a, privado, estado, origen)
    values (r.canal_id, p_jugador, left(public.nombre_pj(p_jugador), 80), 'accion', txt, r.id, r.privado, 'libre', 'web');
  end if;
  update public.publicaciones set estado = 'pendiente' where id = r.id;
end;
$$;

revoke execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean, text[], bigint[]) from public;
grant execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean, text[], bigint[]) to anon, authenticated;
revoke execute on function public.llamar_master(text, bigint, text) from public;
grant execute on function public.llamar_master(text, bigint, text) to anon, authenticated;
