-- Votaciones con plazo: lo que decide el grupo entero («¿Vamos al molino o al
-- cementerio?»), sin veinte mensajes de «yo lo que diga la mayoría».
--
--   · Cuelga de una narración del máster, que abre un hilo o va dentro de uno.
--     Su texto lo compone el servidor (la pregunta, las opciones y el plazo),
--     así que sale a Discord como cualquier narración. Al cerrarla o cambiar
--     el plazo se rehace el texto y se cambia el mensaje de Discord.
--   · Votan los PJ de `votantes` (por defecto, todos los que ven el hilo). El
--     voto se cambia o se quita hasta el plazo. Con `secreta`, nadie ve qué
--     votó cada uno hasta el cierre (sí quién ha votado).
--   · Pasado el plazo ya no se vota, pero decide el máster: la cierra con la
--     opción ganadora (o sin decidir) y, si quiere, publica el resultado en el hilo.
--   · Avisos: al abrirla, a los votantes; poco antes del plazo, a quien no ha
--     votado; al máster, cuando han votado todos y cuando se acaba el plazo.

-- ------------------------------------------------------------- tablas ----
create table if not exists public.votaciones (
  id                  bigint generated always as identity primary key,
  publicacion_id      bigint not null unique references public.publicaciones (id) on delete cascade,
  campana_id          text not null references public.campanas (id) on delete cascade,
  intro               text not null default '' check (char_length(intro) <= 2000),
  pregunta            text not null check (char_length(pregunta) between 1 and 200),
  opciones            text[] not null check (cardinality(opciones) between 2 and 8),
  votantes            text[] not null check (cardinality(votantes) between 1 and 20),
  secreta             boolean not null default false,
  cierra_at           timestamptz not null,
  cerrada_at          timestamptz,
  ganadora            int check (ganadora between 1 and 8),  -- la que decidió el máster (null: sin decidir)
  recordada_at        timestamptz,                           -- aviso a quien no ha votado
  vencida_avisada_at  timestamptz,                           -- aviso al máster: se acabó el plazo
  completa_avisada_at timestamptz,                           -- aviso al máster: ya han votado todos
  created_at          timestamptz not null default now()
);
create index if not exists votaciones_abiertas on public.votaciones (campana_id) where cerrada_at is null;

create table if not exists public.votos (
  votacion_id bigint not null references public.votaciones (id) on delete cascade,
  jugador_id  text not null references public.jugadores (id) on delete cascade,
  opcion      int not null check (opcion between 1 and 8),
  nota        text not null default '' check (char_length(nota) <= 300),
  updated_at  timestamptz not null default now(),
  primary key (votacion_id, jugador_id)
);

alter table public.votaciones enable row level security;
alter table public.votos enable row level security;
drop policy if exists "master de campana" on public.votaciones;
create policy "master de campana" on public.votaciones for select to authenticated
  using (public.es_master_de(campana_id));
drop policy if exists "master de campana" on public.votos;
create policy "master de campana" on public.votos for select to authenticated
  using (public.es_master_de((select campana_id from public.votaciones where id = votacion_id)));

-- --------------------------------------------------------- ayudantes ----
-- «sábado 12 de diciembre a las 20:00», en hora de España (va en el texto de Discord y en los avisos).
create or replace function public.fecha_es(t timestamptz)
returns text
language sql stable set search_path = public
as $$
  select (array['domingo','lunes','martes','miércoles','jueves','viernes','sábado'])[extract(dow from l)::int + 1]
         || ' ' || extract(day from l)::int || ' de '
         || (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from l)::int]
         || ' a las ' || to_char(l, 'HH24:MI')
  from (select t at time zone 'Europe/Madrid' as l) x;
$$;

-- Lo que sale en la publicación (y en Discord): la introducción, la pregunta, las opciones y el pie.
create or replace function public.texto_votacion(v public.votaciones)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_numeros text[] := array['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣'];
  v_lineas  text := '';
  v_n       int;
  v_pie     text;
  i         int;
begin
  for i in 1 .. cardinality(v.opciones) loop
    v_lineas := v_lineas || E'\n' || v_numeros[i] || ' ' || v.opciones[i];
  end loop;
  if v.cerrada_at is null then
    v_pie := 'Vota en la web antes del ' || public.fecha_es(v.cierra_at) || '. Hasta entonces puedes cambiar el voto.';
  else
    select count(*) into v_n from public.votos where votacion_id = v.id and opcion = v.ganadora;
    v_pie := 'Votación cerrada'
      || case when v.ganadora is not null
              then ': **' || v.opciones[v.ganadora] || '** (' || v_n || ' de ' || cardinality(v.votantes) || ' votos)'
              else '.' end;
  end if;
  return left(case when v.intro <> '' then v.intro || E'\n\n' else '' end
              || '🗳️ **' || v.pregunta || '**' || v_lineas || E'\n-# ' || v_pie, 4000);
end;
$$;
revoke execute on function public.texto_votacion(public.votaciones) from public, anon, authenticated;

-- Rehace el texto de la publicación; si ya salió a Discord, que se cambie allí.
create or replace function public.retocar_votacion(v public.votaciones)
returns void
language sql security definer set search_path = public
as $$
  update public.publicaciones p
  set texto = public.texto_votacion(v),
      editar_discord = p.editar_discord or (p.discord_id is not null and p.origen <> 'discord')
  where p.id = v.publicacion_id;
$$;
revoke execute on function public.retocar_votacion(public.votaciones) from public, anon, authenticated;

-- Lo que ve quien mira (el jugador; p_jugador null: el máster, que lo ve todo).
create or replace function public.votacion_json(v public.votaciones, p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_ver_votos boolean := p_jugador is null or not v.secreta or v.cerrada_at is not null;
begin
  return jsonb_build_object(
    'id', v.id, 'publicacion_id', v.publicacion_id, 'raiz_id', public.raiz_de(v.publicacion_id),
    'intro', v.intro, 'pregunta', v.pregunta, 'opciones', to_jsonb(v.opciones),
    'secreta', v.secreta, 'cierra_at', v.cierra_at, 'cerrada_at', v.cerrada_at, 'ganadora', v.ganadora,
    'created_at', v.created_at,
    'votantes', coalesce((
      select jsonb_agg(jsonb_build_object('id', j.id, 'nombre', public.nombre_pj(j.id), 'color', j.color,
                                          'ha_votado', exists (select 1 from public.votos o where o.votacion_id = v.id and o.jugador_id = j.id))
                       order by array_position(v.votantes, j.id))
      from public.jugadores j where j.id = any (v.votantes)), '[]'::jsonb),
    'votos', case when v_ver_votos then coalesce((
      select jsonb_agg(jsonb_build_object('jugador_id', o.jugador_id, 'nombre', public.nombre_pj(o.jugador_id), 'color', j.color,
                                          'opcion', o.opcion, 'nota', o.nota, 'updated_at', o.updated_at)
                       order by o.updated_at)
      from public.votos o join public.jugadores j on j.id = o.jugador_id where o.votacion_id = v.id), '[]'::jsonb) end,
    'mi_voto', case when p_jugador is not null then (
      select jsonb_build_object('opcion', o.opcion, 'nota', o.nota) from public.votos o
      where o.votacion_id = v.id and o.jugador_id = p_jugador) end,
    'puedo', p_jugador is not null and p_jugador = any (v.votantes));
end;
$$;
revoke execute on function public.votacion_json(public.votaciones, text) from public, anon, authenticated;

-- ------------------------------------------------------------ jugador ----
-- Las votaciones de un hilo (en la raíz o en sus respuestas).
create or replace function public.get_votaciones(p_jugador text, p_raiz bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  if not public.ve_hilo(p_jugador, p_raiz) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(public.votacion_json(v, p_jugador) order by v.id)
    from public.votaciones v join public.publicaciones p on p.id = v.publicacion_id
    where v.campana_id = camp and (p.id = p_raiz or p.responde_a = p_raiz)), '[]'::jsonb);
end;
$$;

-- Las abiertas en las que vota (para el aviso de arriba): con plazo y sin cerrar.
create or replace function public.mis_votaciones(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', v.id, 'raiz_id', public.raiz_de(v.publicacion_id), 'pregunta', v.pregunta, 'cierra_at', v.cierra_at,
      'votado', exists (select 1 from public.votos o where o.votacion_id = v.id and o.jugador_id = p_jugador))
      order by v.cierra_at)
    from public.votaciones v
    where v.campana_id = camp and v.cerrada_at is null and v.cierra_at > now()
      and p_jugador = any (v.votantes)), '[]'::jsonb);
end;
$$;

-- Votar, cambiar el voto (o la nota) o quitarlo (p_opcion null).
create or replace function public.votar(p_jugador text, p_votacion bigint, p_opcion int, p_nota text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  v     public.votaciones;
  v_faltan int;
begin
  select * into v from public.votaciones where id = p_votacion and campana_id = camp;
  if v.id is null or not (p_jugador = any (v.votantes)) then
    raise exception 'No votas en esta votación';
  end if;
  if v.cerrada_at is not null or v.cierra_at <= now() then
    raise exception 'La votación ya está cerrada';
  end if;
  if p_opcion is null then
    delete from public.votos where votacion_id = v.id and jugador_id = p_jugador;
    return;
  end if;
  if p_opcion not between 1 and cardinality(v.opciones) then
    raise exception 'Esa opción no existe';
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) > 300 then
    raise exception 'La nota, como mucho, 300 letras';
  end if;
  insert into public.votos (votacion_id, jugador_id, opcion, nota)
  values (v.id, p_jugador, p_opcion, btrim(coalesce(p_nota, '')))
  on conflict (votacion_id, jugador_id) do update set opcion = excluded.opcion, nota = excluded.nota, updated_at = now();

  -- Han votado todos: al máster (una vez).
  select count(*) into v_faltan from unnest(v.votantes) x
  where not exists (select 1 from public.votos o where o.votacion_id = v.id and o.jugador_id = x);
  if v_faltan = 0 and v.completa_avisada_at is null then
    update public.votaciones set completa_avisada_at = now() where id = v.id;
    perform public.encolar_aviso(camp, null, true, '🗳️ Ya han votado todos', v.pregunta,
      '#/master/cronica/' || public.raiz_de(v.publicacion_id));
  end if;
end;
$$;

-- ------------------------------------------------------------- máster ----
-- Abre una votación: un hilo nuevo en el canal (p_raiz null) o una narración dentro de un hilo.
create or replace function public.crear_votacion(
  p_canal bigint, p_raiz bigint, p_intro text, p_pregunta text, p_opciones text[],
  p_cierra timestamptz, p_votantes text[] default '{}', p_secreta boolean default false)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  o         public.publicaciones;
  camp      text;
  v_canal   bigint := p_canal;
  v_opc     text[];
  v_votan   text[];
  v_pub     bigint;
  v         public.votaciones;
  x         text;
begin
  if p_raiz is not null then
    select * into o from public.publicaciones where id = public.raiz_de(p_raiz);
    if o.id is null then raise exception 'Hilo desconocido'; end if;
    v_canal := o.canal_id;
  end if;
  camp := public.campana_de_canal(v_canal);
  if camp is null or not public.es_master_de(camp) then
    raise exception 'Canal desconocido';
  end if;
  if char_length(btrim(coalesce(p_pregunta, ''))) not between 1 and 200 then
    raise exception 'Escribe la pregunta (como mucho, 200 letras)';
  end if;
  if char_length(btrim(coalesce(p_intro, ''))) > 2000 then
    raise exception 'La introducción, como mucho, 2.000 letras';
  end if;
  select array_agg(t order by n) into v_opc
  from (select btrim(t) as t, min(n) as n from unnest(p_opciones) with ordinality u(t, n)
        where btrim(t) <> '' group by btrim(t)) z;
  if coalesce(cardinality(v_opc), 0) not between 2 and 8 then
    raise exception 'Pon entre 2 y 8 opciones distintas';
  end if;
  if exists (select 1 from unnest(v_opc) t where char_length(t) > 100) then
    raise exception 'Cada opción, como mucho, 100 letras';
  end if;
  if p_cierra is null or p_cierra < now() + interval '10 minutes' or p_cierra > now() + interval '30 days' then
    raise exception 'El plazo tiene que ser de 10 minutos a 30 días';
  end if;
  -- Votan los PJ activos de la campaña (no los PNJ) que ven el hilo: los elegidos o, si no hay, todos.
  select array_agg(j.id order by j.orden, j.id) into v_votan
  from public.jugadores j
  where j.campana_id = camp and j.activo and not coalesce(j.pnj, false)
    and (cardinality(coalesce(p_votantes, '{}')) = 0 or j.id = any (p_votantes))
    and (o.id is null or public.ve_hilo(j.id, o.id));
  if coalesce(cardinality(v_votan), 0) = 0 then
    raise exception 'Nadie puede votar: los elegidos no ven el hilo';
  end if;

  -- El texto (lo que sale en Discord y en los avisos) va desde el principio.
  v.intro := btrim(coalesce(p_intro, '')); v.pregunta := btrim(p_pregunta); v.opciones := v_opc;
  v.votantes := v_votan; v.cierra_at := p_cierra;
  insert into public.publicaciones (canal_id, autor, tipo, texto, responde_a, para, privado, estado, origen)
  values (v_canal, 'Narrador', 'narracion', public.texto_votacion(v), o.id, o.jugador_id, coalesce(o.privado, false), 'libre', 'master')
  returning id into v_pub;
  insert into public.votaciones (publicacion_id, campana_id, intro, pregunta, opciones, votantes, secreta, cierra_at)
  values (v_pub, camp, v.intro, v.pregunta, v_opc, v_votan, coalesce(p_secreta, false), p_cierra)
  returning * into v;

  -- Aviso a cada votante. En un hilo, los que ya participan reciben el de la respuesta.
  for x in select unnest(v_votan) loop
    continue when o.id is not null and x = any (public.participantes(o.id));
    perform public.encolar_aviso(camp, x, false, '🗳️ Votación: ' || v.pregunta,
      'Vota antes del ' || public.fecha_es(v.cierra_at) || '.',
      '#/j/' || x || '/cronica/' || coalesce(o.id, v_pub));
  end loop;
  return v_pub;
end;
$$;

-- Las de un hilo, con todo (quién votó qué, aunque sea secreta).
create or replace function public.votaciones_hilo_master(p_raiz bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_de_canal((select canal_id from public.publicaciones where id = p_raiz));
begin
  if camp is null or not public.es_master_de(camp) then
    raise exception 'Hilo desconocido';
  end if;
  return coalesce((
    select jsonb_agg(public.votacion_json(v, null) order by v.id)
    from public.votaciones v join public.publicaciones p on p.id = v.publicacion_id
    where p.id = p_raiz or p.responde_a = p_raiz), '[]'::jsonb);
end;
$$;

-- Las que están sin cerrar (el despacho).
create or replace function public.votaciones_abiertas(p_campana text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.es_master_de(p_campana) then
    raise exception 'No eres el máster de esta campaña';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', v.id, 'raiz_id', public.raiz_de(v.publicacion_id), 'pregunta', v.pregunta, 'cierra_at', v.cierra_at,
      'votos', (select count(*) from public.votos o where o.votacion_id = v.id), 'votantes', cardinality(v.votantes))
      order by v.cierra_at)
    from public.votaciones v where v.campana_id = p_campana and v.cerrada_at is null), '[]'::jsonb);
end;
$$;

-- Cambiar el plazo (sin cerrar). Se puede volver a avisar.
create or replace function public.cambiar_plazo_votacion(p_votacion bigint, p_cierra timestamptz)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v public.votaciones;
begin
  select * into v from public.votaciones where id = p_votacion;
  if v.id is null or not public.es_master_de(v.campana_id) then
    raise exception 'Votación desconocida';
  end if;
  if v.cerrada_at is not null then
    raise exception 'La votación ya está cerrada';
  end if;
  if p_cierra is null or p_cierra < now() + interval '10 minutes' or p_cierra > now() + interval '30 days' then
    raise exception 'El plazo tiene que ser de 10 minutos a 30 días';
  end if;
  update public.votaciones
  set cierra_at = p_cierra, recordada_at = null, vencida_avisada_at = null
  where id = v.id returning * into v;
  perform public.retocar_votacion(v);
end;
$$;

-- Cerrar: la opción que gana (o null, sin decidir) y, si se quiere, el resultado como narración en el hilo.
create or replace function public.cerrar_votacion(p_votacion bigint, p_ganadora int, p_publicar boolean default true, p_texto text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v     public.votaciones;
  v_n   int;
  v_txt text;
begin
  select * into v from public.votaciones where id = p_votacion;
  if v.id is null or not public.es_master_de(v.campana_id) then
    raise exception 'Votación desconocida';
  end if;
  if v.cerrada_at is not null then
    raise exception 'La votación ya está cerrada';
  end if;
  if p_ganadora is not null and p_ganadora not between 1 and cardinality(v.opciones) then
    raise exception 'Esa opción no existe';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) > 3000 then
    raise exception 'El texto, como mucho, 3.000 letras';
  end if;
  update public.votaciones set cerrada_at = now(), ganadora = p_ganadora where id = v.id returning * into v;
  perform public.retocar_votacion(v);

  if p_publicar then
    select count(*) into v_n from public.votos where votacion_id = v.id and opcion = v.ganadora;
    v_txt := '🗳️ ' || v.pregunta || E'\n'
      || case when v.ganadora is not null
              then '**' || v.opciones[v.ganadora] || '** (' || v_n || ' de ' || cardinality(v.votantes) || ' votos)'
              else '**Sin decidir.**' end
      || case when btrim(coalesce(p_texto, '')) <> '' then E'\n\n' || btrim(p_texto) else '' end;
    perform public.contestar_publicacion(v.publicacion_id, v_txt, 'Narrador', null);
  end if;
end;
$$;

-- ---------------------------------------------------------- recordar ----
-- Cada hora: a quien no ha votado, poco antes del plazo (12 h, o la mitad si es corto);
-- al máster, cuando se acaba el plazo.
create or replace function public.recordar_votaciones()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v  public.votaciones;
  x  text;
  n  int;
begin
  for v in select * from public.votaciones
           where cerrada_at is null and recordada_at is null and cierra_at > now()
             and now() >= cierra_at - least(interval '12 hours', (cierra_at - created_at) / 2) loop
    update public.votaciones set recordada_at = now() where id = v.id;
    for x in select unnest(v.votantes) loop
      continue when exists (select 1 from public.votos o where o.votacion_id = v.id and o.jugador_id = x);
      perform public.encolar_aviso(v.campana_id, x, false, '🗳️ Falta tu voto: ' || v.pregunta,
        'Se cierra el ' || public.fecha_es(v.cierra_at) || '.',
        '#/j/' || x || '/cronica/' || public.raiz_de(v.publicacion_id));
    end loop;
  end loop;

  for v in select * from public.votaciones
           where cerrada_at is null and vencida_avisada_at is null and cierra_at <= now() loop
    update public.votaciones set vencida_avisada_at = now() where id = v.id;
    select count(*) into n from public.votos where votacion_id = v.id;
    perform public.encolar_aviso(v.campana_id, null, true, '🗳️ Se acabó el plazo: ' || v.pregunta,
      'Han votado ' || n || ' de ' || cardinality(v.votantes) || '. Ciérrala en el hilo.',
      '#/master/cronica/' || public.raiz_de(v.publicacion_id));
  end loop;
end;
$$;
revoke execute on function public.recordar_votaciones() from public, anon, authenticated;

select cron.unschedule('hermandad-votaciones') where exists (select 1 from cron.job where jobname = 'hermandad-votaciones');
select cron.schedule('hermandad-votaciones', '23 * * * *', 'select public.recordar_votaciones()');

-- ------------------------------------------------------------ permisos ---
revoke execute on function public.get_votaciones(text, bigint) from public;
revoke execute on function public.mis_votaciones(text) from public;
revoke execute on function public.votar(text, bigint, int, text) from public;
grant execute on function public.get_votaciones(text, bigint) to anon, authenticated;
grant execute on function public.mis_votaciones(text) to anon, authenticated;
grant execute on function public.votar(text, bigint, int, text) to anon, authenticated;

revoke execute on function public.crear_votacion(bigint, bigint, text, text, text[], timestamptz, text[], boolean) from public, anon;
revoke execute on function public.votaciones_hilo_master(bigint) from public, anon;
revoke execute on function public.votaciones_abiertas(text) from public, anon;
revoke execute on function public.cambiar_plazo_votacion(bigint, timestamptz) from public, anon;
revoke execute on function public.cerrar_votacion(bigint, int, boolean, text) from public, anon;
grant execute on function public.crear_votacion(bigint, bigint, text, text, text[], timestamptz, text[], boolean) to authenticated;
grant execute on function public.votaciones_hilo_master(bigint) to authenticated;
grant execute on function public.votaciones_abiertas(text) to authenticated;
grant execute on function public.cambiar_plazo_votacion(bigint, timestamptz) to authenticated;
grant execute on function public.cerrar_votacion(bigint, int, boolean, text) to authenticated;
