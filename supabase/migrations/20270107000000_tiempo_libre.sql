-- =============================================================================
-- La Hermandad del Alba · tiempo libre entre misiones
--
--   · El máster abre un periodo (`tiempo_libre`): un título («Entre misiones»),
--     N semanas y una nota (dónde están, qué hay a mano). Uno abierto por
--     campaña. Al abrirlo, aviso push a cada PJ.
--   · Cada jugador reparte sus semanas (`tiempo_libre_semanas`) entre:
--       fabricar   un proyecto de Artesanía (`proyectos`, tipo 'mundano');
--       magico     un proyecto de objeto mágico (tipo 'magico');
--       trabajar   Profesión, Artesanía o Interpretar por dinero;
--       investigar con una tirada si hace falta (Conocimiento, Diplomacia…);
--       descansar, otra.
--     Mientras el máster no la resuelve, la puede cambiar.
--   · El máster aprueba (resolver_semanas): el servidor tira con la ficha (o
--     toma 10) y apunta el avance, el oro y, al terminar, el objeto en el
--     equipo. O la devuelve con una nota (devolver_semana). Va en orden: no se
--     resuelve una semana con otra anterior del mismo PJ sin resolver.
--   · Reglas (las del compendio, categoría «Artesanía»):
--       fabricar  paga 1/3 del precio en materiales; si supera la CD, avanza
--                 resultado × CD en pp; si falla por 5 o más, repone la mitad
--                 del material. «Deprisa» sube la CD en 10.
--       magico    paga la mitad del precio base; avanza 1.000 po de precio base
--                 por día (7.000 por semana; deprisa, el doble y +5 a la CD).
--                 Al acabar, una prueba: si falla, se pierde; por 5 o más, sale
--                 maldito (lo decide el máster, no va al equipo).
--       trabajar  la mitad del resultado en po; Interpretar, por tramos al día
--                 durante 7 días.
--     Sin oro para los materiales, esa semana no avanza.
--   · Los proyectos siguen de un periodo a otro. El máster puede ajustarlos
--     (ajustar_proyecto): precio, CD, materiales que faltan, avance…
--
-- Va después de 20270106000000_ritmo.sql. Idempotente.
-- =============================================================================

-- ---------------------------------------------------------------- tablas --
create table if not exists public.tiempo_libre (
  id          bigint generated always as identity primary key,
  campana_id  text not null references public.campanas (id) on delete cascade,
  titulo      text not null check (char_length(titulo) between 1 and 80),
  semanas     int not null check (semanas between 1 and 26),
  nota        text not null default '' check (char_length(nota) <= 2000),
  abierto     boolean not null default true,
  created_at  timestamptz not null default now(),
  cerrado_at  timestamptz
);
create unique index if not exists tiempo_libre_uno_abierto on public.tiempo_libre (campana_id) where abierto;

create table if not exists public.proyectos (
  id           bigint generated always as identity primary key,
  jugador_id   text not null references public.jugadores (id) on delete cascade,
  nombre       text not null check (char_length(nombre) between 1 and 120),
  ingles       text check (char_length(ingles) <= 120),
  tipo         text not null check (tipo in ('mundano', 'magico')),
  que          text not null check (que ~ '^hab:[a-z0-9-]{1,40}$'),
  -- po: el precio de mercado (mundano) o el precio base (mágico), de todo el lote.
  precio       numeric not null check (precio > 0 and precio <= 1000000),
  cd           int not null check (cd between 1 and 80),
  cantidad     int not null default 1 check (cantidad between 1 and 1000),
  deprisa      boolean not null default false,
  materiales   numeric not null default 0 check (materiales >= 0), -- po que faltan por pagar
  pagado       numeric not null default 0 check (pagado >= 0),      -- po ya pagados en materiales
  avance       numeric not null default 0 check (avance >= 0),      -- pp (mundano) o po de precio base (mágico)
  estado       text not null default 'en_curso'
                 check (estado in ('en_curso', 'terminado', 'fallido', 'maldito', 'abandonado')),
  created_at   timestamptz not null default now(),
  terminado_at timestamptz
);
create index if not exists proyectos_jugador on public.proyectos (jugador_id, estado);

create table if not exists public.tiempo_libre_semanas (
  id          bigint generated always as identity primary key,
  periodo_id  bigint not null references public.tiempo_libre (id) on delete cascade,
  jugador_id  text not null references public.jugadores (id) on delete cascade,
  semana      int not null check (semana between 1 and 26),
  actividad   text not null check (actividad in ('fabricar', 'magico', 'trabajar', 'investigar', 'descansar', 'otra')),
  detalle     text not null default '' check (char_length(detalle) <= 1000),
  proyecto_id bigint references public.proyectos (id) on delete set null,
  que         text check (que ~ '^hab:[a-z0-9-]{1,40}$'),
  modo        text not null default 'd20' check (modo in ('d20', '10')),
  estado      text not null default 'pendiente' check (estado in ('pendiente', 'devuelta', 'resuelta', 'anulada')),
  habilidad   text,
  dado        int,
  bono        int,
  tirada      int,
  resultado   text,
  oro         numeric,
  nota_master text check (char_length(nota_master) <= 2000),
  updated_at  timestamptz not null default now(),
  resuelta_at timestamptz,
  unique (periodo_id, jugador_id, semana)
);

-- Quién ha repartido ya todas sus semanas (para avisar al máster una sola vez).
create table if not exists public.tiempo_libre_listos (
  periodo_id bigint not null references public.tiempo_libre (id) on delete cascade,
  jugador_id text not null references public.jugadores (id) on delete cascade,
  at         timestamptz not null default now(),
  primary key (periodo_id, jugador_id)
);

alter table public.tiempo_libre enable row level security;
alter table public.proyectos enable row level security;
alter table public.tiempo_libre_semanas enable row level security;
alter table public.tiempo_libre_listos enable row level security;

drop policy if exists "master de campana" on public.tiempo_libre;
create policy "master de campana" on public.tiempo_libre for select to authenticated
  using (public.es_master_de(campana_id));
drop policy if exists "master de campana" on public.proyectos;
create policy "master de campana" on public.proyectos for select to authenticated
  using (public.es_master_de(public.campana_de(jugador_id)));
drop policy if exists "master de campana" on public.tiempo_libre_semanas;
create policy "master de campana" on public.tiempo_libre_semanas for select to authenticated
  using (public.es_master_de(public.campana_de(jugador_id)));

-- --------------------------------------------------------------- ayudas --
-- 1500 → «1.500»; 10.5 → «10,5».
create or replace function public.cifra(n numeric)
returns text
language sql stable
as $$ select rtrim(translate(to_char(round(n, 2), 'FM999,999,999,990.99'), ',.', '.,'), ',') $$;

-- Nombre y bonificador de una tirada del PJ, sin fallar (para enseñarlo).
create or replace function public.tirada_info(p_jugador text, p_que text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  t record;
begin
  if p_que is null then
    return null;
  end if;
  select * into t from public.preparar_tirada(p_jugador, p_que);
  -- Con ficha secreta, el bonificador solo si lo tiene revelado (el máster lo ve siempre).
  return jsonb_build_object('nombre', t.nombre, 'bono',
    case when public.ve_tirada(p_jugador, p_jugador, p_que) or public.es_master_de(public.campana_de(p_jugador)) then t.bono end);
exception when others then
  return jsonb_build_object('nombre', p_que, 'bono', null, 'error', sqlerrm);
end;
$$;
revoke execute on function public.tirada_info(text, text) from public, anon, authenticated;

-- La habilidad de la que es copia una clave (artesania-2 → artesania).
create or replace function public.base_habilidad(p_jugador text, p_que text)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(f.datos -> 'habilidades' -> substr(p_que, 5) ->> 'base', regexp_replace(substr(p_que, 5), '-[0-9]+$', ''))
  from public.fichas f where f.jugador_id = p_jugador
$$;
revoke execute on function public.base_habilidad(text, text) from public, anon, authenticated;

create or replace function public.semana_json(s public.tiempo_libre_semanas)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select to_jsonb(s) || jsonb_build_object('que_info', public.tirada_info(s.jugador_id, s.que))
    -- Con ficha secreta, sin bonificador ni total si no lo tiene revelado (el máster lo ve siempre).
    || case when public.ve_tirada(s.jugador_id, s.jugador_id, s.que) or public.es_master_de(public.campana_de(s.jugador_id))
            then '{}'::jsonb
            else jsonb_build_object('bono', null, 'tirada', null, 'tirada_oculta', s.tirada is not null) end
$$;
revoke execute on function public.semana_json(public.tiempo_libre_semanas) from public, anon, authenticated;

create or replace function public.proyecto_json(p public.proyectos)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select to_jsonb(p) || jsonb_build_object('que_info', public.tirada_info(p.jugador_id, p.que))
$$;
revoke execute on function public.proyecto_json(public.proyectos) from public, anon, authenticated;

create or replace function public.periodo_json(t public.tiempo_libre)
returns jsonb
language sql stable
as $$
  select jsonb_build_object('id', t.id, 'titulo', t.titulo, 'semanas', t.semanas, 'nota', t.nota,
    'abierto', t.abierto, 'created_at', t.created_at, 'cerrado_at', t.cerrado_at)
$$;

-- Comprueba que el PJ puede usar esa tirada para esa actividad (o error).
create or replace function public.validar_tirada_tl(p_jugador text, p_que text, p_bases text[])
returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_que is null or p_que !~ '^hab:[a-z0-9-]{1,40}$' then
    raise exception 'Elige una habilidad';
  end if;
  if p_bases is not null and not public.base_habilidad(p_jugador, p_que) = any (p_bases) then
    raise exception 'Esa habilidad no sirve para esto';
  end if;
  perform public.preparar_tirada(p_jugador, p_que);
end;
$$;
revoke execute on function public.validar_tirada_tl(text, text, text[]) from public, anon, authenticated;

-- ============================================================== jugador ==

-- El periodo abierto (o el último, si se cerró hace menos de 3 semanas), sus
-- semanas y los proyectos del PJ.
create or replace function public.get_tiempo_libre(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  t    public.tiempo_libre;
begin
  select * into t from public.tiempo_libre
  where campana_id = camp and (abierto or cerrado_at > now() - interval '21 days')
  order by abierto desc, created_at desc limit 1;
  return jsonb_build_object(
    'periodo', case when t.id is not null then public.periodo_json(t) end,
    'semanas', coalesce((select jsonb_agg(public.semana_json(s) order by s.semana)
                         from public.tiempo_libre_semanas s where s.periodo_id = t.id and s.jugador_id = p_jugador), '[]'),
    'proyectos', coalesce((select jsonb_agg(public.proyecto_json(p) order by p.estado <> 'en_curso', p.created_at desc)
                           from public.proyectos p
                           where p.jugador_id = p_jugador
                             and (p.estado = 'en_curso' or p.terminado_at > now() - interval '60 days')), '[]'),
    'oro', (select oro from public.jugadores where id = p_jugador));
end;
$$;

create or replace function public.crear_proyecto(p_jugador text, p_nombre text, p_tipo text, p_que text,
  p_precio numeric, p_cd int, p_cantidad int, p_deprisa boolean, p_ingles text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  nid bigint;
begin
  perform public.campana_asincrona(p_jugador);
  if p_tipo not in ('mundano', 'magico') then
    raise exception 'Tipo de proyecto desconocido';
  end if;
  if btrim(coalesce(p_nombre, '')) = '' then
    raise exception 'Ponle nombre al objeto';
  end if;
  if coalesce(p_precio, 0) <= 0 or p_precio > 1000000 then
    raise exception 'El precio tiene que ser mayor que 0';
  end if;
  if coalesce(p_cd, 0) not between 1 and 80 then
    raise exception 'La CD va de 1 a 80';
  end if;
  perform public.validar_tirada_tl(p_jugador, p_que, case when p_tipo = 'mundano' then array['artesania'] end);
  if (select count(*) from public.proyectos where jugador_id = p_jugador and estado = 'en_curso') >= 10 then
    raise exception 'Ya tienes 10 proyectos en marcha';
  end if;
  insert into public.proyectos (jugador_id, nombre, ingles, tipo, que, precio, cd, cantidad, deprisa, materiales)
  values (p_jugador, left(btrim(p_nombre), 120), nullif(left(btrim(coalesce(p_ingles, '')), 120), ''), p_tipo, p_que,
          p_precio, p_cd, greatest(coalesce(p_cantidad, 1), 1), coalesce(p_deprisa, false),
          round(p_precio / case p_tipo when 'mundano' then 3 else 2 end, 2))
  returning id into nid;
  return nid;
end;
$$;

-- Mientras no ha empezado, se cambia todo; empezado, solo el nombre y «deprisa».
create or replace function public.cambiar_proyecto(p_jugador text, p_id bigint, p_nombre text, p_que text,
  p_precio numeric, p_cd int, p_cantidad int, p_deprisa boolean, p_ingles text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p public.proyectos;
begin
  perform public.campana_asincrona(p_jugador);
  select * into p from public.proyectos where id = p_id and jugador_id = p_jugador for update;
  if not found or p.estado <> 'en_curso' then
    raise exception 'Ese proyecto no está en marcha';
  end if;
  if btrim(coalesce(p_nombre, '')) = '' then
    raise exception 'Ponle nombre al objeto';
  end if;
  if p.pagado > 0 or p.avance > 0 then
    if p_que is distinct from p.que or p_precio is distinct from p.precio or p_cd is distinct from p.cd
       or greatest(coalesce(p_cantidad, 1), 1) is distinct from p.cantidad then
      raise exception 'Ya está empezado: el precio, la CD o la habilidad te los cambia el máster';
    end if;
  else
    if coalesce(p_precio, 0) <= 0 or p_precio > 1000000 then
      raise exception 'El precio tiene que ser mayor que 0';
    end if;
    if coalesce(p_cd, 0) not between 1 and 80 then
      raise exception 'La CD va de 1 a 80';
    end if;
    perform public.validar_tirada_tl(p_jugador, p_que, case when p.tipo = 'mundano' then array['artesania'] end);
  end if;
  update public.proyectos set
    nombre = left(btrim(p_nombre), 120),
    ingles = nullif(left(btrim(coalesce(p_ingles, '')), 120), ''),
    que = p_que, precio = p_precio, cd = p_cd, cantidad = greatest(coalesce(p_cantidad, 1), 1),
    deprisa = coalesce(p_deprisa, false),
    materiales = case when p.pagado > 0 or p.avance > 0 then p.materiales
                      else round(p_precio / case p.tipo when 'mundano' then 3 else 2 end, 2) end
  where id = p_id;
end;
$$;

create or replace function public.abandonar_proyecto(p_jugador text, p_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.campana_asincrona(p_jugador);
  if exists (select 1 from public.tiempo_libre_semanas
             where proyecto_id = p_id and estado in ('pendiente', 'devuelta')) then
    raise exception 'Antes quítalo de las semanas que tienes sin resolver';
  end if;
  update public.proyectos set estado = 'abandonado', terminado_at = now()
  where id = p_id and jugador_id = p_jugador and estado = 'en_curso';
  if not found then
    raise exception 'Ese proyecto no está en marcha';
  end if;
end;
$$;

create or replace function public.poner_semana(p_jugador text, p_periodo bigint, p_semana int, p_actividad text,
  p_detalle text, p_proyecto bigint, p_que text, p_modo text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  t    public.tiempo_libre;
  s    public.tiempo_libre_semanas;
  p    public.proyectos;
  det   text := left(btrim(coalesce(p_detalle, '')), 1000);
  v_que text := nullif(p_que, '');
  hay  int;
begin
  select * into t from public.tiempo_libre where id = p_periodo and campana_id = camp;
  if not found or not t.abierto then
    raise exception 'Ese tiempo libre ya está cerrado';
  end if;
  if coalesce(p_semana, 0) not between 1 and t.semanas then
    raise exception 'Esa semana no está en el periodo';
  end if;
  select * into s from public.tiempo_libre_semanas
  where periodo_id = p_periodo and jugador_id = p_jugador and semana = p_semana for update;
  if found and s.estado not in ('pendiente', 'devuelta') then
    raise exception 'Esa semana ya está resuelta';
  end if;
  if coalesce(p_modo, 'd20') not in ('d20', '10') then
    raise exception 'Se tira o se toma 10';
  end if;

  if p_actividad in ('fabricar', 'magico') then
    select * into p from public.proyectos where id = p_proyecto and jugador_id = p_jugador;
    if not found or p.estado <> 'en_curso' then
      raise exception 'Elige un proyecto en marcha';
    end if;
    if p.tipo <> (case p_actividad when 'fabricar' then 'mundano' else 'magico' end) then
      raise exception 'Ese proyecto no es de esa clase';
    end if;
    v_que := null;
  elsif p_actividad = 'trabajar' then
    p_proyecto := null;
    perform public.validar_tirada_tl(p_jugador, v_que, array['artesania', 'profesion', 'interpretar']);
  elsif p_actividad in ('investigar', 'otra') then
    p_proyecto := null;
    if det = '' then
      raise exception 'Cuéntale al máster qué hace tu personaje';
    end if;
    if v_que is not null then
      perform public.validar_tirada_tl(p_jugador, v_que, null);
    end if;
  elsif p_actividad = 'descansar' then
    p_proyecto := null;
    v_que := null;
  else
    raise exception 'Actividad desconocida';
  end if;

  insert into public.tiempo_libre_semanas (periodo_id, jugador_id, semana, actividad, detalle, proyecto_id, que, modo)
  values (p_periodo, p_jugador, p_semana, p_actividad, det, p_proyecto, v_que, coalesce(p_modo, 'd20'))
  on conflict (periodo_id, jugador_id, semana) do update set
    actividad = excluded.actividad, detalle = excluded.detalle, proyecto_id = excluded.proyecto_id,
    que = excluded.que, modo = excluded.modo, estado = 'pendiente', updated_at = now();

  -- Ya lo tiene todo repartido: aviso al máster (una vez por periodo).
  select count(*) into hay from public.tiempo_libre_semanas where periodo_id = p_periodo and jugador_id = p_jugador;
  if hay >= t.semanas then
    insert into public.tiempo_libre_listos (periodo_id, jugador_id) values (p_periodo, p_jugador)
    on conflict do nothing;
    if found then
      perform public.encolar_aviso(camp, null, true, '🕯️ ' || public.nombre_pj(p_jugador) || ' ha repartido su tiempo libre',
        t.titulo, '#/master/tiempo');
    end if;
  end if;
end;
$$;

create or replace function public.quitar_semana(p_jugador text, p_periodo bigint, p_semana int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.campana_asincrona(p_jugador);
  delete from public.tiempo_libre_semanas
  where periodo_id = p_periodo and jugador_id = p_jugador and semana = p_semana and estado in ('pendiente', 'devuelta');
end;
$$;

-- =============================================================== máster ==

create or replace function public.tiempo_libre_master(p_campana text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  t public.tiempo_libre;
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  select * into t from public.tiempo_libre where campana_id = p_campana and abierto;
  return jsonb_build_object(
    'periodo', case when t.id is not null then public.periodo_json(t) end,
    'semanas', coalesce((select jsonb_agg(public.semana_json(s) order by s.jugador_id, s.semana)
                         from public.tiempo_libre_semanas s where s.periodo_id = t.id), '[]'),
    'proyectos', coalesce((select jsonb_agg(public.proyecto_json(p) order by p.created_at)
                           from public.proyectos p join public.jugadores j on j.id = p.jugador_id
                           where j.campana_id = p_campana
                             and (p.estado = 'en_curso' or p.terminado_at > now() - interval '60 days'
                                  or p.id in (select proyecto_id from public.tiempo_libre_semanas where periodo_id = t.id))), '[]'),
    'jugadores', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'nombre', public.nombre_pj(j.id), 'jugador', j.nombre, 'oro', j.oro)
                                            order by j.orden, j.nombre)
                           from public.jugadores j where j.campana_id = p_campana and j.activo and not coalesce(j.pnj, false)), '[]'),
    'pasados', coalesce((select jsonb_agg(public.periodo_json(x) order by x.created_at desc)
                         from (select * from public.tiempo_libre where campana_id = p_campana and not abierto
                               order by created_at desc limit 10) x), '[]'));
end;
$$;

-- Lo que pasó en un periodo cerrado (para el historial del máster).
create or replace function public.tiempo_libre_pasado(p_id bigint)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  t public.tiempo_libre;
begin
  select * into t from public.tiempo_libre where id = p_id;
  if not found or not public.es_master_de(t.campana_id) then
    raise exception 'Solo el máster';
  end if;
  return coalesce((select jsonb_agg(public.semana_json(s) || jsonb_build_object('nombre', public.nombre_pj(s.jugador_id),
                                      'proyecto', (select nombre from public.proyectos where id = s.proyecto_id))
                                    order by s.jugador_id, s.semana)
                   from public.tiempo_libre_semanas s where s.periodo_id = p_id and s.estado = 'resuelta'), '[]');
end;
$$;

create or replace function public.abrir_tiempo_libre(p_campana text, p_titulo text, p_semanas int, p_nota text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  nid bigint;
  x   record;
begin
  if not public.es_master_de(p_campana) then
    raise exception 'Solo el máster';
  end if;
  if exists (select 1 from public.tiempo_libre where campana_id = p_campana and abierto) then
    raise exception 'Ya hay un tiempo libre abierto: ciérralo antes';
  end if;
  if btrim(coalesce(p_titulo, '')) = '' then
    raise exception 'Ponle un título';
  end if;
  if coalesce(p_semanas, 0) not between 1 and 26 then
    raise exception 'De 1 a 26 semanas';
  end if;
  insert into public.tiempo_libre (campana_id, titulo, semanas, nota)
  values (p_campana, left(btrim(p_titulo), 80), p_semanas, left(btrim(coalesce(p_nota, '')), 2000))
  returning id into nid;
  for x in select id from public.jugadores where campana_id = p_campana and activo and not coalesce(pnj, false) loop
    perform public.encolar_aviso(p_campana, x.id, false,
      '🕯️ ' || left(btrim(p_titulo), 80) || ': ' || p_semanas || case when p_semanas = 1 then ' semana' else ' semanas' end,
      'Reparte tu tiempo libre: fabricar, trabajar, investigar, descansar…', '#/j/' || x.id || '/tiempo');
  end loop;
  return nid;
end;
$$;

create or replace function public.cambiar_tiempo_libre(p_id bigint, p_titulo text, p_semanas int, p_nota text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  t public.tiempo_libre;
begin
  select * into t from public.tiempo_libre where id = p_id for update;
  if not found or not public.es_master_de(t.campana_id) then
    raise exception 'Solo el máster';
  end if;
  if not t.abierto then
    raise exception 'Ese tiempo libre ya está cerrado';
  end if;
  if btrim(coalesce(p_titulo, '')) = '' then
    raise exception 'Ponle un título';
  end if;
  if coalesce(p_semanas, 0) not between 1 and 26 then
    raise exception 'De 1 a 26 semanas';
  end if;
  if exists (select 1 from public.tiempo_libre_semanas where periodo_id = p_id and semana > p_semanas and estado = 'resuelta') then
    raise exception 'Hay semanas resueltas más allá de la %', p_semanas;
  end if;
  delete from public.tiempo_libre_semanas where periodo_id = p_id and semana > p_semanas;
  if p_semanas > t.semanas then
    delete from public.tiempo_libre_listos where periodo_id = p_id;
  end if;
  update public.tiempo_libre set titulo = left(btrim(p_titulo), 80), semanas = p_semanas,
    nota = left(btrim(coalesce(p_nota, '')), 2000)
  where id = p_id;
end;
$$;

create or replace function public.cerrar_tiempo_libre(p_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  t public.tiempo_libre;
begin
  select * into t from public.tiempo_libre where id = p_id for update;
  if not found or not public.es_master_de(t.campana_id) then
    raise exception 'Solo el máster';
  end if;
  update public.tiempo_libre_semanas set estado = 'anulada', updated_at = now()
  where periodo_id = p_id and estado in ('pendiente', 'devuelta');
  update public.tiempo_libre set abierto = false, cerrado_at = now() where id = p_id;
end;
$$;

create or replace function public.devolver_semana(p_id bigint, p_nota text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  s public.tiempo_libre_semanas;
begin
  select * into s from public.tiempo_libre_semanas where id = p_id for update;
  if not found or not public.es_master_de(public.campana_de(s.jugador_id)) then
    raise exception 'Solo el máster';
  end if;
  if s.estado <> 'pendiente' then
    raise exception 'Esa semana no está pendiente';
  end if;
  if btrim(coalesce(p_nota, '')) = '' then
    raise exception 'Dile por qué se la devuelves';
  end if;
  update public.tiempo_libre_semanas set estado = 'devuelta', nota_master = left(btrim(p_nota), 2000), updated_at = now()
  where id = p_id;
  perform public.encolar_aviso(public.campana_de(s.jugador_id), s.jugador_id, false,
    '🕯️ El máster te devuelve la semana ' || s.semana, left(btrim(p_nota), 200), '#/j/' || s.jugador_id || '/tiempo');
end;
$$;

-- El máster corrige un proyecto (cualquier campo; null = no cambia).
create or replace function public.ajustar_proyecto(p_id bigint, p_nombre text, p_que text, p_precio numeric, p_cd int,
  p_cantidad int, p_deprisa boolean, p_materiales numeric, p_avance numeric, p_estado text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p public.proyectos;
begin
  select * into p from public.proyectos where id = p_id for update;
  if not found or not public.es_master_de(public.campana_de(p.jugador_id)) then
    raise exception 'Solo el máster';
  end if;
  if p_que is not null and p_que is distinct from p.que then
    perform public.validar_tirada_tl(p.jugador_id, p_que, null);
  end if;
  update public.proyectos set
    nombre = coalesce(nullif(left(btrim(p_nombre), 120), ''), nombre),
    que = coalesce(p_que, que),
    precio = coalesce(p_precio, precio),
    cd = coalesce(p_cd, cd),
    cantidad = coalesce(p_cantidad, cantidad),
    deprisa = coalesce(p_deprisa, deprisa),
    materiales = coalesce(p_materiales, materiales),
    avance = coalesce(p_avance, avance),
    estado = coalesce(p_estado, estado),
    terminado_at = case when coalesce(p_estado, estado) = 'en_curso' then null
                        when p_estado is not null and p_estado <> p.estado then now() else terminado_at end
  where id = p_id;
end;
$$;

-- Aprobar y tirar. p_semanas: [{ "id": 1, "nota": "…", "oro": 5 }]. `oro` es un
-- extra del máster (un premio, un gasto); `nota`, lo que le cuenta al jugador.
-- Se resuelven en orden (PJ, semana) y se avisa una vez a cada PJ.
create or replace function public.resolver_semanas(p_semanas jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  e        jsonb;
  s        public.tiempo_libre_semanas;
  p        public.proyectos;
  t        record;
  hay_t    boolean;
  res      text;
  neto     numeric;
  saldo    numeric;
  extra    numeric;
  cd_ef    int;
  objetivo numeric;
  gana     numeric;
  base     text;
  tramo    text;
  pago     numeric;
  materiales_ok boolean;
  hechos   jsonb := '[]'::jsonb;
  quien    text;
  avisos   jsonb := '{}'::jsonb;
begin
  for e in
    select x.value from jsonb_array_elements(coalesce(p_semanas, '[]'::jsonb)) x
    join public.tiempo_libre_semanas w on w.id = (x.value ->> 'id')::bigint
    order by w.jugador_id, w.semana
  loop
    select * into s from public.tiempo_libre_semanas where id = (e ->> 'id')::bigint for update;
    if not found or not public.es_master_de(public.campana_de(s.jugador_id)) then
      raise exception 'Solo el máster';
    end if;
    if s.estado <> 'pendiente' then
      raise exception 'La semana % de % no está pendiente', s.semana, public.nombre_pj(s.jugador_id);
    end if;
    if not (select abierto from public.tiempo_libre where id = s.periodo_id) then
      raise exception 'Ese tiempo libre ya está cerrado';
    end if;
    if exists (select 1 from public.tiempo_libre_semanas
               where periodo_id = s.periodo_id and jugador_id = s.jugador_id and semana < s.semana
                 and estado in ('pendiente', 'devuelta')) then
      raise exception 'Antes, las semanas anteriores de %', public.nombre_pj(s.jugador_id);
    end if;

    res := '';
    neto := 0;
    hay_t := false;
    select null::text as nombre, null::int as dado, null::int as bono, null::int as total, null::int[] as dados into t;

    if s.actividad in ('fabricar', 'magico') then
      select * into p from public.proyectos where id = s.proyecto_id for update;
      if not found or p.estado <> 'en_curso' then
        res := 'El proyecto ya no está en marcha.';
      else
        -- Materiales: se pagan antes de trabajar.
        materiales_ok := true;
        if p.materiales > 0 then
          select coalesce(oro, 0) into saldo from public.jugadores where id = s.jugador_id for update;
          if saldo < p.materiales then
            materiales_ok := false;
            res := format('No le llega el oro para los materiales (%s po; tiene %s): esta semana no avanza.',
                          public.cifra(p.materiales), public.cifra(saldo));
          else
            update public.jugadores set oro = oro - p.materiales where id = s.jugador_id;
            neto := neto - p.materiales;
            res := format('Paga %s po de materiales. ', public.cifra(p.materiales));
            p.pagado := p.pagado + p.materiales;
            p.materiales := 0;
          end if;
        end if;

        if materiales_ok and p.tipo = 'mundano' then
          cd_ef := p.cd + case when p.deprisa then 10 else 0 end;
          select * into t from public.hacer_tirada(s.jugador_id, p.que, s.modo, 0);
          hay_t := true;
          objetivo := p.precio * 10;
          if t.total >= cd_ef then
            p.avance := p.avance + t.total * cd_ef;
            if p.avance >= objetivo then
              p.avance := objetivo;
              p.estado := 'terminado';
              res := res || format('Avanza %s pp y lo termina: %s pasa al equipo.', public.cifra(t.total * cd_ef), p.nombre);
            else
              res := res || format('Avanza %s pp: lleva %s de %s pp.', public.cifra(t.total * cd_ef),
                                   public.cifra(p.avance), public.cifra(objetivo));
            end if;
          elsif cd_ef - t.total >= 5 then
            pago := round(p.precio / 6, 2);
            select coalesce(oro, 0) into saldo from public.jugadores where id = s.jugador_id for update;
            if saldo >= pago then
              update public.jugadores set oro = oro - pago where id = s.jugador_id;
              neto := neto - pago;
              p.pagado := p.pagado + pago;
              res := res || format('Falla por 5 o más contra CD %s: se estropea la mitad del material y repone %s po.', cd_ef, public.cifra(pago));
            else
              p.materiales := p.materiales + pago;
              res := res || format('Falla por 5 o más contra CD %s: se estropea la mitad del material. Le faltan %s po para reponerlo.', cd_ef, public.cifra(pago));
            end if;
          else
            res := res || format('Falla contra CD %s: esta semana no avanza.', cd_ef);
          end if;

        elsif materiales_ok then
          -- Objeto mágico: 1.000 po de precio base por día; la prueba, al acabar.
          p.avance := least(p.avance + case when p.deprisa then 14000 else 7000 end, p.precio);
          if p.avance >= p.precio then
            cd_ef := p.cd + case when p.deprisa then 5 else 0 end;
            select * into t from public.hacer_tirada(s.jugador_id, p.que, s.modo, 0);
            hay_t := true;
            if t.total >= cd_ef then
              p.estado := 'terminado';
              res := res || format('Lo termina y supera la CD %s: %s pasa al equipo.', cd_ef, p.nombre);
            elsif cd_ef - t.total >= 5 then
              p.estado := 'maldito';
              res := res || format('Lo termina, pero falla la CD %s por 5 o más: sale maldito. Lo decide el máster.', cd_ef);
            else
              p.estado := 'fallido';
              res := res || format('Lo termina, pero falla la CD %s: no funciona y se pierden los materiales.', cd_ef);
            end if;
          else
            res := res || format('Avanza: lleva %s de %s po de precio base.', public.cifra(p.avance), public.cifra(p.precio));
          end if;
        end if;

        if p.estado = 'terminado' then
          insert into public.inventario (jugador_id, item, cantidad, notas, visible, ingles)
          values (s.jugador_id, p.nombre, p.cantidad, 'Fabricado en el tiempo libre.', true, p.ingles);
        end if;
        update public.proyectos set avance = p.avance, materiales = p.materiales, pagado = p.pagado, estado = p.estado,
          terminado_at = case when p.estado <> 'en_curso' then now() end
        where id = p.id;
      end if;

    elsif s.actividad = 'trabajar' then
      select * into t from public.hacer_tirada(s.jugador_id, s.que, s.modo, 0);
      hay_t := true;
      base := public.base_habilidad(s.jugador_id, s.que);
      if base = 'interpretar' then
        -- Por tramos, cada día de la semana.
        select case when t.total >= 30 then 'extraordinaria' when t.total >= 25 then 'memorable'
                    when t.total >= 20 then 'muy buena' when t.total >= 15 then 'agradable'
                    when t.total >= 10 then 'del montón' end into tramo;
        gana := coalesce((
          select sum(case when t.total >= 30 then (1 + floor(random() * 6)) + (1 + floor(random() * 6)) + (1 + floor(random() * 6))
                          when t.total >= 25 then 1 + floor(random() * 6)
                          when t.total >= 20 then ((1 + floor(random() * 10)) + (1 + floor(random() * 10)) + (1 + floor(random() * 10))) / 10
                          when t.total >= 15 then (1 + floor(random() * 10)) / 10
                          when t.total >= 10 then (1 + floor(random() * 10)) / 100
                          else 0 end)
          from generate_series(1, 7)), 0);
        gana := round(gana, 2);
        if tramo is null then
          res := 'Nadie se para a escucharle: no saca nada.';
        else
          res := format('Actuación %s: saca %s po en la semana.', tramo, public.cifra(gana));
        end if;
      else
        gana := round(t.total / 2.0, 2);
        res := format('Gana %s po.', public.cifra(gana));
      end if;
      if gana > 0 then
        update public.jugadores set oro = oro + gana where id = s.jugador_id;
        neto := neto + gana;
      end if;

    elsif s.que is not null then
      select * into t from public.hacer_tirada(s.jugador_id, s.que, s.modo, 0);
      hay_t := true;
    end if;

    -- Extra del máster.
    extra := coalesce((e ->> 'oro')::numeric, 0);
    if extra <> 0 then
      select coalesce(oro, 0) into saldo from public.jugadores where id = s.jugador_id for update;
      if saldo + extra < 0 then
        raise exception 'A % no le llega el oro: tiene % po', public.nombre_pj(s.jugador_id), public.cifra(saldo);
      end if;
      update public.jugadores set oro = oro + extra where id = s.jugador_id;
      neto := neto + extra;
    end if;

    update public.tiempo_libre_semanas set
      estado = 'resuelta',
      habilidad = case when hay_t then t.nombre end,
      dado = case when hay_t then t.dado end,
      bono = case when hay_t then t.bono end,
      tirada = case when hay_t then t.total end,
      resultado = nullif(btrim(res), ''),
      oro = nullif(neto, 0),
      nota_master = nullif(left(btrim(coalesce(e ->> 'nota', '')), 2000), ''),
      resuelta_at = now(), updated_at = now()
    where id = s.id;

    hechos := hechos || jsonb_build_array(jsonb_build_object('id', s.id, 'resultado', nullif(btrim(res), '')));
    avisos := jsonb_set(avisos, array[s.jugador_id],
      coalesce(avisos -> s.jugador_id, '[]'::jsonb) || to_jsonb('Semana ' || s.semana || ': ' || coalesce(
        nullif(btrim(res), ''),
        nullif(left(btrim(coalesce(e ->> 'nota', '')), 80), ''),
        case when hay_t then t.nombre || case when public.ficha_secreta(s.jugador_id) then '' else ' ' || t.total end || '.' end,
        'hecha.')));
  end loop;

  for quien in select jsonb_object_keys(avisos) loop
    perform public.encolar_aviso(public.campana_de(quien), quien, false,
      '🕯️ Tiempo libre: ' || case when jsonb_array_length(avisos -> quien) = 1 then 'el máster ha resuelto una semana'
                                  else 'el máster ha resuelto ' || jsonb_array_length(avisos -> quien) || ' semanas' end,
      left((select string_agg(x, ' · ') from jsonb_array_elements_text(avisos -> quien) x), 240),
      '#/j/' || quien || '/tiempo');
  end loop;
  return hechos;
end;
$$;

-- ---------------------------------------------------------------- permisos --
revoke execute on function public.get_tiempo_libre(text) from public;
revoke execute on function public.crear_proyecto(text, text, text, text, numeric, int, int, boolean, text) from public;
revoke execute on function public.cambiar_proyecto(text, bigint, text, text, numeric, int, int, boolean, text) from public;
revoke execute on function public.abandonar_proyecto(text, bigint) from public;
revoke execute on function public.poner_semana(text, bigint, int, text, text, bigint, text, text) from public;
revoke execute on function public.quitar_semana(text, bigint, int) from public;
grant execute on function public.get_tiempo_libre(text) to anon, authenticated;
grant execute on function public.crear_proyecto(text, text, text, text, numeric, int, int, boolean, text) to anon, authenticated;
grant execute on function public.cambiar_proyecto(text, bigint, text, text, numeric, int, int, boolean, text) to anon, authenticated;
grant execute on function public.abandonar_proyecto(text, bigint) to anon, authenticated;
grant execute on function public.poner_semana(text, bigint, int, text, text, bigint, text, text) to anon, authenticated;
grant execute on function public.quitar_semana(text, bigint, int) to anon, authenticated;

revoke execute on function public.tiempo_libre_master(text) from public, anon;
revoke execute on function public.tiempo_libre_pasado(bigint) from public, anon;
revoke execute on function public.abrir_tiempo_libre(text, text, int, text) from public, anon;
revoke execute on function public.cambiar_tiempo_libre(bigint, text, int, text) from public, anon;
revoke execute on function public.cerrar_tiempo_libre(bigint) from public, anon;
revoke execute on function public.devolver_semana(bigint, text) from public, anon;
revoke execute on function public.ajustar_proyecto(bigint, text, text, numeric, int, int, boolean, numeric, numeric, text) from public, anon;
revoke execute on function public.resolver_semanas(jsonb) from public, anon;
grant execute on function public.tiempo_libre_master(text) to authenticated;
grant execute on function public.tiempo_libre_pasado(bigint) to authenticated;
grant execute on function public.abrir_tiempo_libre(text, text, int, text) to authenticated;
grant execute on function public.cambiar_tiempo_libre(bigint, text, int, text) to authenticated;
grant execute on function public.cerrar_tiempo_libre(bigint) to authenticated;
grant execute on function public.devolver_semana(bigint, text) to authenticated;
grant execute on function public.ajustar_proyecto(bigint, text, text, numeric, int, int, boolean, numeric, numeric, text) to authenticated;
grant execute on function public.resolver_semanas(jsonb) to authenticated;
