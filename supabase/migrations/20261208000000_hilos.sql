-- =============================================================================
-- La Hermandad del Alba · hilos y participantes
--
--   · Un hilo = una publicación raíz (responde_a null) y todo lo que cuelga de
--     ella (responde_a = la raíz; nunca respuestas a respuestas).
--   · En el canal solo salen las raíces, con un resumen (cuántas respuestas, la
--     última, quién participa y si te toca tirar). El hilo se abre aparte, en
--     orden cronológico (get_hilo).
--   · Participantes de un hilo: su autor, con quien iba (destinatario), quien
--     escribe en él y a quien implica el máster (implicados). Un hilo privado
--     solo lo ven ellos (y el máster), y todos pueden responder en él.
--   · Pedir una tirada a alguien NO le mete en el hilo: así el máster puede
--     pedir Percepción a quien escucha a escondidas una conversación privada.
--     Ve su petición y su resultado (mis_tiradas), no la conversación; si el
--     máster quiere que se entere, le implica.
--   · El jugador responde dentro de un hilo (responder_hilo). Si lo que escribe
--     no es charla ni pensamiento, el hilo vuelve a esperar al máster.
--
-- Va después de 20261207000000_peticiones.sql. Idempotente.
-- =============================================================================

alter table public.publicaciones add column if not exists implicados text[] not null default '{}';

-- La raíz del hilo de una publicación.
create or replace function public.raiz_de(p_id bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select coalesce(responde_a, id) from public.publicaciones where id = p_id $$;

-- Quién participa en un hilo (ids de jugador, sin repetir).
create or replace function public.participantes(p_raiz bigint)
returns text[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(distinct x) filter (where x is not null), '{}')
  from (
    select r.jugador_id as x from public.publicaciones r where r.id = p_raiz
    union all select r.destinatario from public.publicaciones r where r.id = p_raiz
    union all select unnest(r.implicados) from public.publicaciones r where r.id = p_raiz
    union all select h.jugador_id from public.publicaciones h where h.responde_a = p_raiz
  ) s;
$$;

-- ¿Puede este jugador ver el hilo? Público, o privado y participa en él.
create or replace function public.ve_hilo(p_jugador text, p_raiz bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.publicaciones r
    where r.id = p_raiz and (not r.privado or p_jugador = any (public.participantes(r.id)))
  );
$$;

-- Lo que sale de cada publicación para el jugador (mismo formato en el canal y en el hilo).
create or replace function public.publicacion_json(p public.publicaciones, p_jugador text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id, 'canal_id', p.canal_id, 'jugador_id', p.jugador_id, 'autor', p.autor,
    'color', (select color from public.jugadores where id = p.jugador_id),
    'tipo', p.tipo, 'texto', p.texto, 'destinatario', p.destinatario,
    'destinatario_nombre', case when p.destinatario is not null then public.nombre_pj(p.destinatario) end,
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

-- El canal: solo las raíces que puede ver, con el resumen de su hilo.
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
        and (p_antes is null or r.id < p_antes)
        and (not r.privado or p_jugador = any (public.participantes(r.id)))
      order by r.id desc
      limit 60
    ) s
  ), '[]'::jsonb);
end;
$$;

-- Un hilo entero, en orden.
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
                        from unnest(public.participantes(r.id)) x)),
    'respuestas', coalesce((select jsonb_agg(public.publicacion_json(h, p_jugador) order by h.id)
                            from public.publicaciones h where h.responde_a = r.id), '[]'::jsonb)
  );
end;
$$;

-- Hilos abiertos en los que el jugador tiene algo que hacer (tirar) o participa: para la cabecera de la crónica.
create or replace function public.mis_hilos(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'canal_id', r.canal_id, 'autor', r.autor, 'texto', left(r.texto, 120), 'estado', r.estado,
      'me_toca', exists (select 1 from public.publicaciones h
                         where h.responde_a = r.id and h.tipo = 'peticion' and h.para = p_jugador and h.tirada is null),
      'ultima_at', greatest(r.created_at, (select max(h.created_at) from public.publicaciones h where h.responde_a = r.id))
    ) order by r.id desc)
    from public.publicaciones r
    join public.canales c on c.id = r.canal_id and c.campana_id = camp and c.activo
    where r.responde_a is null and r.estado in ('pendiente', 'espera')
      and p_jugador = any (public.participantes(r.id))
  ), '[]'::jsonb);
end;
$$;

-- Las tiradas que el máster le ha pedido (las pendientes y las de los últimos
-- dos días), vea o no el hilo: quien escucha a escondidas tira sin ver la conversación.
create or replace function public.mis_tiradas(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(public.publicacion_json(h, p_jugador) || jsonb_build_object(
      've_hilo', public.ve_hilo(p_jugador, h.responde_a),
      'tirada_at', h.tirada_at
    ) order by h.id desc)
    from (
      select h.* from public.publicaciones h
      join public.canales c on c.id = h.canal_id and c.campana_id = camp
      where h.tipo = 'peticion' and h.para = p_jugador
        and (h.tirada is null or h.tirada_at > now() - interval '2 days')
      order by h.id desc
      limit 10
    ) h
  ), '[]'::jsonb);
end;
$$;

-- El jugador responde dentro de un hilo.
create or replace function public.responder_hilo(p_jugador text, p_raiz bigint, p_tipo text, p_texto text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  r     public.publicaciones;
  txt   text := btrim(coalesce(p_texto, ''));
  nuevo bigint;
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

  insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, responde_a, privado, estado, origen)
  values (r.canal_id, p_jugador, left(public.nombre_pj(p_jugador), 80), p_tipo, txt, r.id, r.privado, 'libre', 'web')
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

-- ------------------------------------------------------------- máster ----

-- Pedir tirada y contestar siempre van a la raíz del hilo. Quien tiene que
-- tirar NO pasa a participar: ve su petición (mis_tiradas), no el hilo.
create or replace function public.pedir_tirada(
  p_publicacion bigint, p_para text, p_que text, p_modo text default 'd20', p_extra int default 0,
  p_cd int default null, p_cd_visible boolean default false, p_texto text default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  o     public.publicaciones;
  nuevo bigint;
begin
  select * into o from public.publicaciones where id = public.raiz_de(p_publicacion) for update;
  if not found or not public.es_master_de(public.campana_de_canal(o.canal_id)) then
    raise exception 'Publicación desconocida';
  end if;
  if o.estado not in ('libre', 'pendiente', 'espera') then
    raise exception 'Eso ya está cerrado';
  end if;
  if p_para is null or not exists (select 1 from public.jugadores where id = p_para and activo
                                     and campana_id = public.campana_de_canal(o.canal_id)) then
    raise exception 'Elige quién tira';
  end if;
  if not public.que_valido(p_que) then
    raise exception 'Tirada desconocida';
  end if;
  if coalesce(p_modo, 'd20') <> 'd20' and not (p_que like 'hab:%' or p_que like 'car:%') then
    raise exception 'Solo se puede tomar 10 o 20 en habilidades y características';
  end if;
  if p_cd is not null and p_cd not between 0 and 100 then
    raise exception 'CD fuera de rango';
  end if;
  if not public.que_sin_ficha(p_que) then
    perform public.preparar_tirada(p_para, p_que);
  end if;

  insert into public.publicaciones (canal_id, autor, tipo, texto, responde_a, para, que, modo, extra, cd, cd_visible, privado, estado, origen, habilidad)
  values (o.canal_id, 'El máster', 'peticion',
          coalesce(nullif(btrim(coalesce(p_texto, '')), ''), 'Tira.'), o.id, p_para, p_que, coalesce(p_modo, 'd20'),
          coalesce(p_extra, 0), p_cd, coalesce(p_cd_visible, false), o.privado, 'libre', 'master',
          case when public.que_sin_ficha(p_que) then case when p_que = 'd20' then 'd20' else substr(p_que, 7) end
               else (select nombre from public.preparar_tirada(p_para, p_que)) end)
  returning id into nuevo;

  update public.publicaciones set estado = 'espera' where id = o.id;
  return nuevo;
end;
$$;

create or replace function public.contestar_publicacion(p_publicacion bigint, p_texto text, p_autor text default 'El máster')
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  o     public.publicaciones;
  nuevo bigint;
begin
  select * into o from public.publicaciones where id = public.raiz_de(p_publicacion);
  if not found or not public.es_master_de(public.campana_de_canal(o.canal_id)) then
    raise exception 'Publicación desconocida';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) not between 1 and 4000 then
    raise exception 'Escribe la respuesta';
  end if;
  insert into public.publicaciones (canal_id, autor, tipo, texto, responde_a, para, privado, estado, origen)
  values (o.canal_id, left(coalesce(nullif(btrim(p_autor), ''), 'El máster'), 80), 'narracion', btrim(p_texto),
          o.id, o.jugador_id, o.privado, 'libre', 'master')
  returning id into nuevo;
  return nuevo;
end;
$$;

-- Meter (o sacar) a un jugador en un hilo: escena de grupo, o que vea uno privado.
create or replace function public.implicar(p_raiz bigint, p_jugador text, p_si boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r public.publicaciones;
begin
  select * into r from public.publicaciones where id = public.raiz_de(p_raiz) for update;
  if not found or not public.es_master_de(public.campana_de_canal(r.canal_id)) then
    raise exception 'Hilo desconocido';
  end if;
  if not exists (select 1 from public.jugadores where id = p_jugador and campana_id = public.campana_de_canal(r.canal_id)) then
    raise exception 'Ese jugador no está en la campaña';
  end if;
  update public.publicaciones set implicados = case
    when p_si then array(select distinct x from unnest(implicados || p_jugador) x)
    else array_remove(implicados, p_jugador) end
  where id = r.id;
end;
$$;

-- Oro, objetos y traspasos para los participantes de un hilo. Lo usan resolver
-- (que cierra) y continuar (que no). Devuelve el resumen para pintarlo.
-- p_efectos: [{ "jugador": "ana", "oro": -10, "objetos": [{item, cantidad, notas}],
--              "traspasos": [{ "inventario_id": 12, "cantidad": 1 }] }]
create or replace function public.aplicar_efectos(p_partes text[], p_efectos jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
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
  for e in select * from jsonb_array_elements(coalesce(p_efectos, '[]'::jsonb)) loop
    quien := e ->> 'jugador';
    if quien is null or not quien = any (p_partes) then
      raise exception 'Los efectos son solo para quien participa en el hilo';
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
      if not found or inv.jugador_id = quien or not inv.jugador_id = any (p_partes) then
        raise exception 'Ese objeto no es de otro participante';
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
  return resumen;
end;
$$;

-- Resolver: cierra el hilo (resuelta, rechazada o vista), con sus efectos.
create or replace function public.resolver_publicacion(
  p_id bigint, p_estado text, p_resultado text, p_respuesta text, p_efectos jsonb default '[]'::jsonb, p_cd int default null
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p       public.publicaciones;
  resumen jsonb := '[]'::jsonb;
begin
  if p_estado not in ('resuelta', 'rechazada', 'vista') then
    raise exception 'Estado no válido';
  end if;
  if p_resultado is not null and p_resultado not in ('exito', 'parcial', 'fallo', 'sin_tirada') then
    raise exception 'Resultado no válido';
  end if;
  if p_cd is not null and p_cd not between 0 and 100 then
    raise exception 'CD fuera de rango';
  end if;

  select * into p from public.publicaciones where id = public.raiz_de(p_id) for update;
  if not found or not public.es_master_de(public.campana_de_canal(p.canal_id)) then
    raise exception 'Publicación desconocida';
  end if;
  if p.estado not in ('libre', 'pendiente', 'espera') then
    raise exception 'Eso ya estaba resuelto';
  end if;

  if p_estado = 'resuelta' then
    resumen := public.aplicar_efectos(public.participantes(p.id), p_efectos);
  end if;

  update public.publicaciones set
    estado       = p_estado,
    resultado    = case when p_estado = 'resuelta' then p_resultado end,
    respuesta_dm = nullif(btrim(coalesce(p_respuesta, '')), ''),
    efectos      = resumen,
    cd           = coalesce(p_cd, cd),
    resuelta_at  = now(),
    resolucion_a_discord = p_estado <> 'vista' and not p.privado
                           and exists (select 1 from public.canales_discord where canal_id = p.canal_id)
  where id = p.id;

  delete from public.publicaciones where responde_a = p.id and tipo = 'peticion' and tirada is null;
end;
$$;

-- Continuar: el máster contesta con resultado y efectos, pero el hilo sigue
-- abierto (queda como una respuesta del máster dentro del hilo).
create or replace function public.continuar_hilo(
  p_raiz bigint, p_resultado text, p_respuesta text, p_efectos jsonb default '[]'::jsonb, p_autor text default 'El máster'
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  r       public.publicaciones;
  resumen jsonb;
  nuevo   bigint;
begin
  if p_resultado is not null and p_resultado not in ('exito', 'parcial', 'fallo', 'sin_tirada') then
    raise exception 'Resultado no válido';
  end if;
  select * into r from public.publicaciones where id = public.raiz_de(p_raiz) for update;
  if not found or not public.es_master_de(public.campana_de_canal(r.canal_id)) then
    raise exception 'Hilo desconocido';
  end if;
  if r.estado not in ('libre', 'pendiente', 'espera') then
    raise exception 'Este hilo ya está cerrado';
  end if;
  resumen := public.aplicar_efectos(public.participantes(r.id), p_efectos);
  if btrim(coalesce(p_respuesta, '')) = '' and jsonb_array_length(resumen) = 0 and p_resultado is null then
    raise exception 'Escribe qué pasa';
  end if;

  insert into public.publicaciones (canal_id, autor, tipo, texto, responde_a, para, privado, estado, origen, resultado, efectos)
  values (r.canal_id, left(coalesce(nullif(btrim(p_autor), ''), 'El máster'), 80), 'narracion',
          coalesce(nullif(btrim(coalesce(p_respuesta, '')), ''), '…'), r.id, r.jugador_id, r.privado, 'libre', 'master',
          p_resultado, resumen)
  returning id into nuevo;

  -- Le toca a los jugadores (salvo que aún haya tiradas sin hacer).
  update public.publicaciones set estado = case
    when exists (select 1 from public.publicaciones where responde_a = r.id and tipo = 'peticion' and tirada is null) then 'espera'
    else 'libre' end
  where id = r.id;
  return nuevo;
end;
$$;

-- --------------------------------------------------------------- permisos --
do $$
declare f text;
begin
  execute 'revoke execute on function public.aplicar_efectos(text[], jsonb) from public, anon, authenticated';
  foreach f in array array[
    'public.resolver_publicacion(bigint, text, text, text, jsonb, int)',
    'public.continuar_hilo(bigint, text, text, jsonb, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.raiz_de(bigint)', 'public.participantes(bigint)', 'public.ve_hilo(text, bigint)',
    'public.publicacion_json(public.publicaciones, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- Las usan las políticas y la app del máster.
  execute 'grant execute on function public.participantes(bigint) to authenticated';

  foreach f in array array[
    'public.get_cronica(text, bigint, bigint)', 'public.get_hilo(text, bigint)', 'public.mis_hilos(text)', 'public.mis_tiradas(text)',
    'public.responder_hilo(text, bigint, text, text)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;

  foreach f in array array[
    'public.pedir_tirada(bigint, text, text, text, int, int, boolean, text)',
    'public.contestar_publicacion(bigint, text, text)', 'public.implicar(bigint, text, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
