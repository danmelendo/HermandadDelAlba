-- =============================================================================
-- La Hermandad del Alba · más tiradas: ataques, fórmulas de dados y el máster
--
--   · 'ataque:cac' / 'ataque:dist': ataque base + Fuerza / Destreza (de la ficha).
--   · 'dados:NdM': cualquier fórmula (1-20 dados de 2, 3, 4, 6, 8, 10, 12, 20
--     o 100 caras) más el modificador `extra`: daño, porcentajes, lo que sea.
--     Cada dado queda en `dados` (int[]); `dado` sigue siendo solo el d20.
--   · 'd20' y 'dados:…' no necesitan ficha: puede tirarlos el máster en sus
--     publicaciones (un PNJ) y quien escribe en Discord sin estar asignado.
--   · Todo lo tira el servidor, como antes (trigger publicacion_tirada).
--
-- Va después de 20261204000000_escenas.sql. Idempotente.
-- =============================================================================

alter table public.publicaciones add column if not exists dados int[];

alter table public.publicaciones drop constraint if exists publicaciones_que;
alter table public.publicaciones add constraint publicaciones_que check (que ~
  '^(hab:[a-z0-9-]{1,40}|salv:(fort|ref|vol)|car:(fue|des|con|int|sab|car)|ini|bmc|ataque:(cac|dist)|d20|dados:([1-9]|1[0-9]|20)d(2|3|4|6|8|10|12|20|100))$');

-- Qué tiradas son válidas (lo comparten publicar y tirar_en_publicacion).
create or replace function public.que_valido(p_que text)
returns boolean
language sql immutable
as $$
  select p_que ~ '^(hab:[a-z0-9-]{1,40}|salv:(fort|ref|vol)|car:(fue|des|con|int|sab|car)|ini|bmc|ataque:(cac|dist)|d20|dados:([1-9]|1[0-9]|20)d(2|3|4|6|8|10|12|20|100))$'
$$;

-- Las que no miran la ficha.
create or replace function public.que_sin_ficha(p_que text)
returns boolean
language sql immutable
as $$ select p_que = 'd20' or p_que like 'dados:%' $$;

-- ------------------------------------------------------- qué se tira -------
-- Como antes, más los ataques.
create or replace function public.preparar_tirada(p_jugador text, p_que text, out nombre text, out bono int)
language plpgsql stable security definer set search_path = public
as $$
declare
  d   jsonb;
  k   text;
  h   jsonb;
  v   jsonb;
  b   jsonb;
  det text;
begin
  if p_que = 'd20' then
    nombre := 'd20';
    bono := 0;
    return;
  end if;

  select datos into d from public.fichas where jugador_id = p_jugador;
  if d is null then
    raise exception 'Sin ficha no se puede tirar';
  end if;

  if p_que like 'hab:%' then
    k := substr(p_que, 5);
    h := d -> 'habilidades' -> k;
    nombre := coalesce((select x.n from (values
      ('acrobacias', 'Acrobacias'), ('artesania', 'Artesanía'), ('averiguar-intenciones', 'Averiguar intenciones'),
      ('conocimiento-arcano', 'Conocimiento (arcano)'), ('conocimiento-dungeons', 'Conocimiento (dungeons)'),
      ('conocimiento-geografia', 'Conocimiento (geografía)'), ('conocimiento-historia', 'Conocimiento (historia)'),
      ('conocimiento-ingenieria', 'Conocimiento (ingeniería)'), ('conocimiento-local', 'Conocimiento (local)'),
      ('conocimiento-naturaleza', 'Conocimiento (naturaleza)'), ('conocimiento-nobleza', 'Conocimiento (nobleza)'),
      ('conocimiento-planos', 'Conocimiento (los planos)'), ('conocimiento-religion', 'Conocimiento (religión)'),
      ('conocimiento-conjuros', 'Conocimiento de conjuros'), ('diplomacia', 'Diplomacia'), ('disfrazarse', 'Disfrazarse'),
      ('enganar', 'Engañar'), ('escapismo', 'Escapismo'), ('interpretar', 'Interpretar'), ('intimidar', 'Intimidar'),
      ('inutilizar-mecanismo', 'Inutilizar mecanismo'), ('juego-de-manos', 'Juego de manos'), ('linguistica', 'Lingüística'),
      ('montar', 'Montar'), ('nadar', 'Nadar'), ('percepcion', 'Percepción'), ('profesion', 'Profesión'), ('sanar', 'Sanar'),
      ('sigilo', 'Sigilo'), ('supervivencia', 'Supervivencia'), ('tasacion', 'Tasación'), ('trato-animales', 'Trato con animales'),
      ('trepar', 'Trepar'), ('usar-objeto-magico', 'Usar objeto mágico'), ('volar', 'Volar')
    ) as x (c, n) where x.c = coalesce(h ->> 'base', k)), k);
    det := nullif(btrim(coalesce(h ->> 'detalle', '')), '');
    if det is not null then
      nombre := nombre || ' (' || det || ')';
    end if;
    if h is null then
      raise exception 'Tu ficha no tiene %', nombre;
    end if;
    if jsonb_typeof(h -> 'total') <> 'number' then
      raise exception 'Sin rangos no se puede usar %', nombre;
    end if;
    bono := round((h ->> 'total')::numeric);

  elsif p_que like 'salv:%' then
    k := substr(p_que, 6);
    nombre := case k when 'fort' then 'Fortaleza' when 'ref' then 'Reflejos' else 'Voluntad' end;
    v := d -> 'salvaciones' -> k;
    if jsonb_typeof(v) = 'number' then bono := round(v::text::numeric); end if;

  elsif p_que like 'car:%' then
    k := substr(p_que, 5);
    nombre := case k when 'fue' then 'Fuerza' when 'des' then 'Destreza' when 'con' then 'Constitución'
                     when 'int' then 'Inteligencia' when 'sab' then 'Sabiduría' else 'Carisma' end;
    v := d -> 'atributos' -> k;
    if jsonb_typeof(v) = 'number' then bono := floor((v::text::numeric - 10) / 2); end if;

  elsif p_que like 'ataque:%' then
    k := substr(p_que, 8);
    nombre := case k when 'cac' then 'Ataque cuerpo a cuerpo' else 'Ataque a distancia' end;
    b := d -> 'combate' -> 'bab';
    v := d -> 'atributos' -> (case k when 'cac' then 'fue' else 'des' end);
    if jsonb_typeof(b) = 'number' and jsonb_typeof(v) = 'number' then
      bono := round(b::text::numeric) + floor((v::text::numeric - 10) / 2);
    end if;

  elsif p_que = 'ini' then
    nombre := 'Iniciativa';
    v := d -> 'combate' -> 'ini';
    if jsonb_typeof(v) = 'number' then bono := round(v::text::numeric); end if;

  elsif p_que = 'bmc' then
    nombre := 'Maniobra de combate';
    v := d -> 'combate' -> 'bmc';
    if jsonb_typeof(v) = 'number' then bono := round(v::text::numeric); end if;
  end if;

  if bono is null then
    raise exception 'Tu ficha no tiene %', coalesce(nombre, p_que);
  end if;
end;
$$;

-- La tirada. d20 (con tomar 10/20 en habilidades y características) o una
-- fórmula NdM. `dado` = el d20 natural (null en fórmulas); `dados` = cada dado.
drop function if exists public.hacer_tirada(text, text, text, int);
create or replace function public.hacer_tirada(p_jugador text, p_que text, p_modo text, p_extra int,
  out nombre text, out dado int, out bono int, out total int, out dados int[])
language plpgsql volatile security definer set search_path = public
as $$
declare
  n int;
  caras int;
  t record;
begin
  if not public.que_valido(p_que) then
    raise exception 'Tirada desconocida';
  end if;
  if coalesce(p_modo, 'd20') <> 'd20' and not (p_que like 'hab:%' or p_que like 'car:%') then
    raise exception 'Solo se puede tomar 10 o 20 en habilidades y características';
  end if;
  if coalesce(p_extra, 0) not between -50 and 50 then
    raise exception 'Modificador fuera de rango';
  end if;

  if p_que like 'dados:%' then
    n := split_part(substr(p_que, 7), 'd', 1)::int;
    caras := split_part(substr(p_que, 7), 'd', 2)::int;
    select array_agg(1 + floor(random() * caras)::int) into dados from generate_series(1, n);
    nombre := substr(p_que, 7);
    bono := 0;
    dado := null;
    total := (select sum(x) from unnest(dados) x)::int + coalesce(p_extra, 0);
    return;
  end if;

  if p_jugador is null and p_que <> 'd20' then
    raise exception 'Esa tirada necesita la ficha de un personaje';
  end if;
  select * into t from public.preparar_tirada(p_jugador, p_que);
  nombre := t.nombre;
  bono := t.bono;
  dado := case coalesce(p_modo, 'd20') when '10' then 10 when '20' then 20 else 1 + floor(random() * 20)::int end;
  dados := null;
  total := dado + bono + coalesce(p_extra, 0);
end;
$$;
revoke execute on function public.hacer_tirada(text, text, text, int) from public, anon, authenticated;

-- Al insertar: se tira aquí. Sin jugador (máster, Discord sin asignar) solo
-- d20 y fórmulas. Desde Discord, una tirada imposible no pierde el mensaje.
create or replace function public.publicacion_tirada()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  t record;
begin
  new.dado := null;
  new.bono := null;
  new.dados := null;
  new.tirada := null;
  new.tirada_at := null;
  if new.que is null or (new.jugador_id is null and not public.que_sin_ficha(new.que)) then
    new.que := null;
    return new;
  end if;
  begin
    select * into t from public.hacer_tirada(new.jugador_id, new.que, new.modo, new.extra);
    new.habilidad := t.nombre;
    new.dado := t.dado;
    new.bono := t.bono;
    new.dados := t.dados;
    new.tirada := t.total;
    new.tirada_at := now();
  exception when others then
    if new.origen = 'discord' then
      new.que := null;
      new.extra := 0;
      new.modo := 'd20';
    else
      raise;
    end if;
  end;
  return new;
end;
$$;

-- ------------------------------------------------------------- jugador ----
create or replace function public.publicar(
  p_jugador text, p_canal bigint, p_tipo text, p_texto text,
  p_destinatario text default null, p_que text default null, p_modo text default 'd20', p_extra int default 0,
  p_pide_master boolean default false, p_privado boolean default false
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  txt   text := btrim(coalesce(p_texto, ''));
  pide  boolean;
  que   text := nullif(btrim(coalesce(p_que, '')), '');
  nuevo bigint;
begin
  if not exists (select 1 from public.canales where id = p_canal and campana_id = camp and activo) then
    raise exception 'Canal desconocido';
  end if;
  if p_tipo not in ('pensamiento', 'charla', 'accion', 'entre_pj', 'comercio', 'trueque',
                    'prueba', 'entrenamiento', 'artesania', 'profesion', 'investigar') then
    raise exception 'Tipo de publicación desconocido';
  end if;
  if char_length(txt) not between 1 and 4000 then
    raise exception 'Cuéntalo en menos de 4000 caracteres';
  end if;
  if p_tipo in ('entre_pj', 'trueque') and p_destinatario is null then
    raise exception 'Elige con quién';
  end if;
  if p_destinatario is not null and (p_destinatario = p_jugador or not exists (
       select 1 from public.jugadores where id = p_destinatario and activo and campana_id = camp)) then
    raise exception 'Ese personaje no está en la campaña';
  end if;

  if p_tipo in ('pensamiento', 'charla') then
    que := null;
  end if;
  if p_tipo = 'prueba' and que is null then
    raise exception 'Elige qué tiras';
  end if;
  if que is not null and not public.que_valido(que) then
    raise exception 'Tirada desconocida';
  end if;
  if coalesce(p_modo, 'd20') not in ('d20', '10', '20') then
    raise exception 'Modo de tirada desconocido';
  end if;

  pide := case
    when p_tipo in ('comercio', 'trueque', 'prueba', 'entrenamiento', 'artesania', 'profesion', 'investigar') then true
    when p_tipo in ('pensamiento', 'charla') then false
    else coalesce(p_pide_master, false)
  end;

  if pide and (select count(*) from public.publicaciones where jugador_id = p_jugador and estado = 'pendiente') >= 15 then
    raise exception 'Ya tienes 15 cosas esperando al máster';
  end if;
  if (select count(*) from public.publicaciones where jugador_id = p_jugador and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Demasiadas publicaciones seguidas: espera unos minutos';
  end if;

  insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, destinatario, que, modo, extra, privado, estado, origen)
  values (p_canal, p_jugador, left(public.nombre_pj(p_jugador), 80), p_tipo, txt, p_destinatario,
          que, coalesce(p_modo, 'd20'), coalesce(p_extra, 0), coalesce(p_privado, false),
          case when pide then 'pendiente' else 'libre' end, 'web')
  returning id into nuevo;
  return nuevo;
end;
$$;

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
      select jsonb_build_object(
        'id', p.id, 'canal_id', p.canal_id, 'jugador_id', p.jugador_id, 'autor', p.autor, 'color', j.color,
        'tipo', p.tipo, 'texto', p.texto, 'destinatario', p.destinatario,
        'destinatario_nombre', case when p.destinatario is not null then public.nombre_pj(p.destinatario) end,
        'habilidad', p.habilidad, 'tirada', p.tirada, 'que', p.que, 'modo', p.modo, 'dado', p.dado,
        'bono', p.bono, 'extra', p.extra, 'dados', to_jsonb(p.dados), 'cd', p.cd,
        'privado', p.privado, 'estado', p.estado,
        'resultado', p.resultado, 'respuesta_dm', p.respuesta_dm, 'efectos', p.efectos, 'origen', p.origen,
        'created_at', p.created_at, 'resuelta_at', p.resuelta_at
      ) as x
      from public.publicaciones p
      left join public.jugadores j on j.id = p.jugador_id
      where p.canal_id = p_canal
        and (p_antes is null or p.id < p_antes)
        and (not p.privado or p.jugador_id = p_jugador)
      order by p.id desc
      limit 60
    ) s
  ), '[]'::jsonb);
end;
$$;

-- -------------------------------------------------------------- máster ----
create or replace function public.tirar_en_publicacion(p_id bigint, p_que text, p_modo text default 'd20', p_extra int default 0)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p public.publicaciones;
  t record;
begin
  select * into p from public.publicaciones where id = p_id for update;
  if not found or not public.es_master_de(public.campana_de_canal(p.canal_id)) then
    raise exception 'Publicación desconocida';
  end if;
  if p.jugador_id is null and not public.que_sin_ficha(p_que) then
    raise exception 'Sin personaje solo se puede tirar un d20 o una fórmula de dados';
  end if;
  if p.tirada is not null then
    raise exception 'Ya tiene tirada';
  end if;
  if p.estado not in ('libre', 'pendiente') then
    raise exception 'Ya está resuelta';
  end if;
  select * into t from public.hacer_tirada(p.jugador_id, p_que, p_modo, p_extra);
  update public.publicaciones set
    que = p_que, modo = coalesce(p_modo, 'd20'), extra = coalesce(p_extra, 0),
    habilidad = t.nombre, dado = t.dado, bono = t.bono, dados = t.dados, tirada = t.total, tirada_at = now()
  where id = p_id;
end;
$$;

-- --------------------------------------------------------------- permisos --
revoke execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean) from public;
revoke execute on function public.get_cronica(text, bigint, bigint) from public;
revoke execute on function public.tirar_en_publicacion(bigint, text, text, int) from public, anon;
grant execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean) to anon, authenticated;
grant execute on function public.get_cronica(text, bigint, bigint) to anon, authenticated;
grant execute on function public.tirar_en_publicacion(bigint, text, text, int) to authenticated;
