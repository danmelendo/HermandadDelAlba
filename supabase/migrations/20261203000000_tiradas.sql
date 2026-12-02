-- =============================================================================
-- La Hermandad del Alba · tiradas de dados
--
--   · La tirada la hace el SERVIDOR al insertar la publicación (trigger), con el
--     bonificador sacado de la ficha guardada: ni el móvil ni Discord pueden
--     elegir el dado ni el bonificador. El jugador solo dice QUÉ tira (`que`),
--     si toma 10 o 20 (`modo`) y los modificadores de la situación (`extra`).
--   · `que`: 'hab:<clave>' (total de la habilidad, ya con atributo, rangos, clase
--     y penalizador de armadura), 'salv:fort|ref|vol', 'car:fue…', 'ini', 'bmc'
--     o 'd20' (a secas).
--   · El máster puede tirar por el jugador en una publicación que no la tenía
--     (tirar_en_publicacion) y pone la CD al resolver.
--
-- Va después de 20261202000000_cronica_tablon_foundry.sql. Idempotente.
-- =============================================================================

alter table public.publicaciones add column if not exists que text;
alter table public.publicaciones add column if not exists modo text not null default 'd20';
alter table public.publicaciones add column if not exists dado int;
alter table public.publicaciones add column if not exists bono int;
alter table public.publicaciones add column if not exists extra int not null default 0;
alter table public.publicaciones add column if not exists cd int;
alter table public.publicaciones add column if not exists tirada_at timestamptz;

do $$
begin
  alter table public.publicaciones add constraint publicaciones_que
    check (que ~ '^(hab:[a-z0-9-]{1,40}|salv:(fort|ref|vol)|car:(fue|des|con|int|sab|car)|ini|bmc|d20)$');
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table public.publicaciones add constraint publicaciones_modo check (modo in ('d20', '10', '20'));
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table public.publicaciones add constraint publicaciones_dado check (dado between 1 and 20);
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table public.publicaciones add constraint publicaciones_extra check (extra between -50 and 50);
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table public.publicaciones add constraint publicaciones_cd check (cd between 0 and 100);
exception when duplicate_object then null;
end $$;

-- ------------------------------------------------------- qué se tira -------
-- Nombre y bonificador de una tirada, leídos de la ficha del jugador.
create or replace function public.preparar_tirada(p_jugador text, p_que text, out nombre text, out bono int)
language plpgsql stable security definer set search_path = public
as $$
declare
  d   jsonb;
  k   text;
  h   jsonb;
  v   jsonb;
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

-- La tirada en sí. Tomar 10 o 20 solo en habilidades y características (en PF1
-- no se toma 10 en salvaciones, iniciativa ni maniobras).
create or replace function public.hacer_tirada(p_jugador text, p_que text, p_modo text, p_extra int,
  out nombre text, out dado int, out bono int, out total int)
language plpgsql volatile security definer set search_path = public
as $$
declare
  t record;
begin
  if coalesce(p_modo, 'd20') <> 'd20' and not (p_que like 'hab:%' or p_que like 'car:%') then
    raise exception 'Solo se puede tomar 10 o 20 en habilidades y características';
  end if;
  if coalesce(p_extra, 0) not between -50 and 50 then
    raise exception 'Modificador fuera de rango';
  end if;
  select * into t from public.preparar_tirada(p_jugador, p_que);
  nombre := t.nombre;
  bono := t.bono;
  dado := case coalesce(p_modo, 'd20') when '10' then 10 when '20' then 20 else 1 + floor(random() * 20)::int end;
  total := dado + bono + coalesce(p_extra, 0);
end;
$$;

-- Al insertar: si pide tirada, se tira aquí. Lo que llegue en dado/bono/tirada
-- se ignora. Desde Discord, una tirada imposible no pierde el mensaje: se queda
-- sin tirada (y el máster puede tirar después).
create or replace function public.publicacion_tirada()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  t record;
begin
  new.dado := null;
  new.bono := null;
  new.tirada := null;
  new.tirada_at := null;
  if new.que is null or new.jugador_id is null then
    new.que := null;
    return new;
  end if;
  begin
    select * into t from public.hacer_tirada(new.jugador_id, new.que, new.modo, new.extra);
    new.habilidad := t.nombre;
    new.dado := t.dado;
    new.bono := t.bono;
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
drop trigger if exists publicacion_tirada on public.publicaciones;
create trigger publicacion_tirada before insert on public.publicaciones
  for each row execute function public.publicacion_tirada();

-- ------------------------------------------------------------- jugador ----

drop function if exists public.publicar(text, bigint, text, text, text, text, int, boolean, boolean);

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

  -- Charla y pensamientos no llevan dados; una prueba, siempre.
  if p_tipo in ('pensamiento', 'charla') then
    que := null;
  end if;
  if p_tipo = 'prueba' and que is null then
    raise exception 'Elige qué tiras';
  end if;
  if que is not null and que !~ '^(hab:[a-z0-9-]{1,40}|salv:(fort|ref|vol)|car:(fue|des|con|int|sab|car)|ini|bmc|d20)$' then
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

  -- El trigger publicacion_tirada tira el dado.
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
        'bono', p.bono, 'extra', p.extra, 'cd', p.cd,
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

-- El máster tira por el jugador (la publicación no traía tirada).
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
  if p.jugador_id is null then
    raise exception 'No hay jugador del que sacar los bonificadores';
  end if;
  if p.dado is not null then
    raise exception 'Ya tiene tirada';
  end if;
  if p.estado not in ('libre', 'pendiente') then
    raise exception 'Ya está resuelta';
  end if;
  select * into t from public.hacer_tirada(p.jugador_id, p_que, p_modo, p_extra);
  update public.publicaciones set
    que = p_que, modo = coalesce(p_modo, 'd20'), extra = coalesce(p_extra, 0),
    habilidad = t.nombre, dado = t.dado, bono = t.bono, tirada = t.total, tirada_at = now()
  where id = p_id;
end;
$$;

-- Igual que antes, con la CD.
drop function if exists public.resolver_publicacion(bigint, text, text, text, jsonb);

create or replace function public.resolver_publicacion(
  p_id bigint, p_estado text, p_resultado text, p_respuesta text, p_efectos jsonb default '[]'::jsonb, p_cd int default null
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p       public.publicaciones;
  partes  text[];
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
  if p_estado not in ('resuelta', 'rechazada') then
    raise exception 'Estado no válido';
  end if;
  if p_resultado is not null and p_resultado not in ('exito', 'parcial', 'fallo', 'sin_tirada') then
    raise exception 'Resultado no válido';
  end if;
  if p_cd is not null and p_cd not between 0 and 100 then
    raise exception 'CD fuera de rango';
  end if;

  select * into p from public.publicaciones where id = p_id for update;
  if not found or not public.es_master_de(public.campana_de_canal(p.canal_id)) then
    raise exception 'Publicación desconocida';
  end if;
  if p.estado not in ('libre', 'pendiente') then
    raise exception 'Eso ya estaba resuelto';
  end if;
  partes := array_remove(array[p.jugador_id, p.destinatario], null);

  if p_estado = 'resuelta' then
    for e in select * from jsonb_array_elements(coalesce(p_efectos, '[]'::jsonb)) loop
      quien := e ->> 'jugador';
      if quien is null or not quien = any (partes) then
        raise exception 'Los efectos son solo para el autor o el destinatario';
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
        if not found or inv.jugador_id = quien or not inv.jugador_id = any (partes) then
          raise exception 'Ese objeto no es de la otra parte';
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
  end if;

  update public.publicaciones set
    estado       = p_estado,
    resultado    = case when p_estado = 'resuelta' then p_resultado end,
    respuesta_dm = nullif(btrim(coalesce(p_respuesta, '')), ''),
    efectos      = resumen,
    cd           = p_cd,
    resuelta_at  = now(),
    resolucion_a_discord = not p.privado and exists (select 1 from public.canales_discord where canal_id = p.canal_id)
  where id = p_id;
end;
$$;

-- --------------------------------------------------------------- permisos --
revoke execute on function public.preparar_tirada(text, text) from public, anon, authenticated;
revoke execute on function public.hacer_tirada(text, text, text, int) from public, anon, authenticated;
revoke execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean) from public;
revoke execute on function public.get_cronica(text, bigint, bigint) from public;
revoke execute on function public.tirar_en_publicacion(bigint, text, text, int) from public, anon;
revoke execute on function public.resolver_publicacion(bigint, text, text, text, jsonb, int) from public, anon;

grant execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean) to anon, authenticated;
grant execute on function public.get_cronica(text, bigint, bigint) to anon, authenticated;
grant execute on function public.tirar_en_publicacion(bigint, text, text, int) to authenticated;
grant execute on function public.resolver_publicacion(bigint, text, text, text, jsonb, int) to authenticated;
