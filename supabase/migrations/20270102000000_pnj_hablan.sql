-- =============================================================================
-- La Hermandad del Alba · los PNJ con ficha hablan en la crónica
--
--   · PNJ de cada canal: se eligen entre los PNJ con ficha (jugadores.pnj);
--     pnjs.jugador_id dice cuál es (el nombre se copia al añadirlo).
--   · El máster publica como «Narrador» o como un PNJ con ficha: la publicación
--     lleva jugador_id = el del PNJ (su nombre, su color y su retrato, también
--     en Discord) y origen = master. Eso no lo hace participante del hilo ni
--     dispara los avisos de «hilo nuevo de un jugador».
--   · contestar_publicacion(…, p_pnj): contestar en un hilo como un PNJ.
--
-- Va después de 20270101000000_codex_permiso_foundry.sql. Idempotente.
-- Redefine participantes (de 20261208000000_hilos.sql), publicacion_avisos (de
-- 20261221000000_imagenes.sql) y contestar_publicacion (de 20261208000000_hilos.sql).
-- =============================================================================

alter table public.pnjs add column if not exists jugador_id text references public.jugadores(id) on delete cascade;
create unique index if not exists pnjs_ficha_por_canal on public.pnjs (canal_id, jugador_id) where jugador_id is not null;

-- Los participantes de un hilo: los jugadores (lo que firma el máster como PNJ no cuenta).
create or replace function public.participantes(p_raiz bigint)
returns text[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(distinct x) filter (where x is not null), '{}')
  from (
    select r.jugador_id as x from public.publicaciones r where r.id = p_raiz and r.origen <> 'master'
    union all select r.destinatario from public.publicaciones r where r.id = p_raiz
    union all select unnest(r.con) from public.publicaciones r where r.id = p_raiz
    union all select unnest(r.implicados) from public.publicaciones r where r.id = p_raiz
    union all select h.jugador_id from public.publicaciones h where h.responde_a = p_raiz and h.origen <> 'master'
  ) s;
$$;

create or replace function public.publicacion_avisos()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    -- (lo que escribe el máster como PNJ lleva jugador_id, pero no es de un jugador).
    elsif new.jugador_id is not null and new.origen <> 'master' then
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
$function$;

drop function if exists public.contestar_publicacion(bigint, text, text);
create or replace function public.contestar_publicacion(p_publicacion bigint, p_texto text, p_autor text default 'Narrador', p_pnj text default null)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  o     public.publicaciones;
  camp  text;
  pnj   text;
  nuevo bigint;
begin
  select * into o from public.publicaciones where id = public.raiz_de(p_publicacion);
  camp := public.campana_de_canal(o.canal_id);
  if o.id is null or not public.es_master_de(camp) then
    raise exception 'Publicación desconocida';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) not between 1 and 4000 then
    raise exception 'Escribe la respuesta';
  end if;
  -- Como un PNJ con ficha: su nombre (el de la ficha) y su jugador_id.
  if p_pnj is not null then
    select j.id into pnj from public.jugadores j where j.id = p_pnj and j.pnj and j.campana_id = camp;
    if pnj is null then
      raise exception 'Ese PNJ no tiene ficha en la campaña';
    end if;
  end if;
  insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, responde_a, para, privado, estado, origen)
  values (o.canal_id, pnj,
          left(case when pnj is not null then public.nombre_pj(pnj) else coalesce(nullif(btrim(p_autor), ''), 'Narrador') end, 80),
          case when pnj is not null then 'charla' else 'narracion' end, btrim(p_texto),
          o.id, o.jugador_id, o.privado, 'libre', 'master')
  returning id into nuevo;
  return nuevo;
end;
$$;
revoke execute on function public.contestar_publicacion(bigint, text, text, text) from public, anon;
grant execute on function public.contestar_publicacion(bigint, text, text, text) to authenticated;
