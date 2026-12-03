-- =============================================================================
-- La Hermandad del Alba · sumar gente a un hilo ya abierto
--
--   · responder_hilo acepta p_con (personajes) y p_pnjs (PNJ del canal): quien
--     responde puede sumar a varios a la vez. Pasan a ser del hilo (se añaden a
--     `con` de la raíz) y la respuesta guarda a quién sumó (sale «suma a…»).
--   · Push: a quien se suma se le dice que le han sumado, no «X en el hilo».
--
-- Va después de 20261218000000_tirada_resultado.sql. Idempotente.
-- =============================================================================

drop function if exists public.responder_hilo(text, bigint, text, text);
create or replace function public.responder_hilo(
  p_jugador text, p_raiz bigint, p_tipo text, p_texto text,
  p_con text[] default null, p_pnjs bigint[] default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp   text := public.campana_asincrona(p_jugador);
  r      public.publicaciones;
  txt    text := btrim(coalesce(p_texto, ''));
  ya     text[];
  nuevos text[];
  pnjs   text[] := '{}';
  base   text[];
  x      text;
  nuevo  bigint;
begin
  select * into r from public.publicaciones where id = p_raiz and responde_a is null for update;
  if not found or public.campana_de_canal(r.canal_id) <> camp or not public.ve_hilo(p_jugador, r.id) then
    raise exception 'Hilo desconocido';
  end if;
  if r.estado in ('resuelta', 'rechazada', 'vista') then
    raise exception 'Este hilo ya está cerrado: abre uno nuevo';
  end if;
  if p_tipo not in ('pensamiento', 'charla', 'accion', 'comercio', 'entrenamiento', 'artesania', 'profesion', 'investigar') then
    raise exception 'Tipo de publicación desconocido';
  end if;
  if char_length(txt) not between 1 and 4000 then
    raise exception 'Cuéntalo en menos de 4000 caracteres';
  end if;
  if (select count(*) from public.publicaciones where jugador_id = p_jugador and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Demasiadas publicaciones seguidas: espera unos minutos';
  end if;

  -- A quién se suma: los que aún no están, sin repetir, en el orden elegido.
  ya := public.participantes(r.id);
  select coalesce(array_agg(y order by o), '{}') into nuevos
  from (select y, min(o) as o from unnest(coalesce(p_con, '{}')) with ordinality u(y, o)
        where y is not null and y <> p_jugador and not (y = any (ya)) group by y) s;
  foreach x in array nuevos loop
    if not exists (select 1 from public.jugadores where id = x and activo and campana_id = camp) then
      raise exception 'Ese personaje no está en la campaña';
    end if;
  end loop;
  -- Lo viejo solo tenía destinatario: se conserva al pasar a la lista.
  base := case when cardinality(r.con) = 0 and r.destinatario is not null then array[r.destinatario] else r.con end;
  if cardinality(base) + cardinality(nuevos) > 8 then
    raise exception 'Como mucho, ocho personajes en un hilo';
  end if;

  -- PNJ: los visibles de este canal que aún no están.
  if cardinality(coalesce(p_pnjs, '{}')) > 0 then
    select coalesce(array_agg(n.nombre order by array_position(p_pnjs, n.id)), '{}') into pnjs
    from public.pnjs n where n.id = any (p_pnjs) and n.canal_id = r.canal_id and n.visible;
    if cardinality(pnjs) <> (select count(distinct y) from unnest(p_pnjs) y) then
      raise exception 'Ese PNJ no está aquí';
    end if;
    select coalesce(array_agg(y order by o), '{}') into pnjs
    from unnest(pnjs) with ordinality u(y, o) where not (y = any (r.con_pnj));
    if cardinality(r.con_pnj) + cardinality(pnjs) > 8 then
      raise exception 'Como mucho, ocho PNJ en un hilo';
    end if;
  end if;

  -- Primero se suman (así el aviso de la respuesta ya les llega).
  if cardinality(nuevos) > 0 or cardinality(pnjs) > 0 then
    update public.publicaciones
    set con = base || nuevos, con_pnj = con_pnj || pnjs, destinatario = coalesce(destinatario, nuevos[1])
    where id = r.id;
  end if;

  insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, responde_a, con, con_pnj, privado, estado, origen)
  values (r.canal_id, p_jugador, left(public.nombre_pj(p_jugador), 80), p_tipo, txt, r.id, nuevos, pnjs, r.privado, 'libre', 'web')
  returning id into nuevo;

  -- Le toca al máster si es una intención (no hablar ni pensar) o si el máster ya
  -- lleva el hilo (ha contestado o continuado en él). Si espera una tirada, sigue esperando.
  if r.estado = 'libre' and (p_tipo not in ('pensamiento', 'charla')
       or exists (select 1 from public.publicaciones where responde_a = r.id and origen = 'master')) then
    update public.publicaciones set estado = 'pendiente' where id = r.id;
  end if;
  return nuevo;
end;
$$;
revoke execute on function public.responder_hilo(text, bigint, text, text, text[], bigint[]) from public;
grant execute on function public.responder_hilo(text, bigint, text, text, text[], bigint[]) to anon, authenticated;

-- ------------------------------------------------------------------ push --
-- Igual que en 20261212000000_con_quien.sql, salvo el aviso a quien se suma.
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
        perform public.encolar_aviso(camp, x, false,
          case when x = any (new.con) then new.autor || ' te suma a la conversación'
               else new.autor || ' en el hilo de ' || r.autor end,
          left(new.texto, 160), '#/j/' || x || '/cronica/' || r.id);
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
