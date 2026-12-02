-- =============================================================================
-- La Hermandad del Alba · el máster decide: peticiones de tirada
--
--   · El jugador solo dice lo que quiere hacer. No elige tiradas ni decide si
--     interviene el máster: charla y pensamiento quedan libres, y cualquier
--     otra cosa queda pendiente del máster.
--   · El máster pide una tirada en una publicación (pedir_tirada): se crea una
--     publicación de tipo 'peticion' (responde_a = la original, para = quién
--     tira) con qué tirar, el modo, sus modificadores y la CD (oculta o
--     visible). La original pasa a 'espera' (espera la tirada del jugador).
--   · El jugador tira (tirar_peticion): tira el servidor, con su ficha. La
--     original vuelve a 'pendiente', a la cola del máster, con el resultado.
--   · El máster contesta (narración con responde_a), pide otra tirada o
--     resuelve: resuelta, rechazada o 'vista' (sin más, sin sello).
--   · Lo privado lo ven su autor, el máster y aquel a quien va (`para`).
--
-- Va después de 20261206000000_contenedores.sql. Idempotente.
-- =============================================================================

alter table public.publicaciones add column if not exists responde_a bigint references public.publicaciones (id) on delete cascade;
alter table public.publicaciones add column if not exists para text references public.jugadores (id) on delete set null;
alter table public.publicaciones add column if not exists cd_visible boolean not null default false;
create index if not exists publicaciones_responde_a on public.publicaciones (responde_a);
create index if not exists publicaciones_para on public.publicaciones (para) where tirada is null;

alter table public.publicaciones drop constraint if exists publicaciones_tipo_check;
alter table public.publicaciones add constraint publicaciones_tipo_check check (tipo in (
  'pensamiento', 'charla', 'accion', 'entre_pj', 'comercio', 'trueque', 'prueba', 'entrenamiento',
  'artesania', 'profesion', 'investigar', 'narracion', 'peticion'));
alter table public.publicaciones drop constraint if exists publicaciones_estado_check;
alter table public.publicaciones add constraint publicaciones_estado_check check (estado in (
  'libre', 'pendiente', 'espera', 'resuelta', 'rechazada', 'vista'));
-- 20d100 + 50 puede pasar de 2000.
alter table public.publicaciones drop constraint if exists publicaciones_tirada_check;
alter table public.publicaciones add constraint publicaciones_tirada_check check (tirada between -100 and 2100);

-- ------------------------------------------------- la tirada al insertar ---
-- Una petición se inserta SIN tirar: tira el jugador después (tirar_peticion).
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
  if new.tipo = 'peticion' then
    return new;
  end if;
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

-- El jugador ya no tira por su cuenta (p_que, p_modo, p_extra y p_pide_master
-- se ignoran: se conservan para no romper llamadas viejas).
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
  tipo  text := case when p_tipo = 'prueba' then 'accion' else p_tipo end;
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
  if tipo in ('entre_pj', 'trueque') and p_destinatario is null then
    raise exception 'Elige con quién';
  end if;
  if p_destinatario is not null and (p_destinatario = p_jugador or not exists (
       select 1 from public.jugadores where id = p_destinatario and activo and campana_id = camp)) then
    raise exception 'Ese personaje no está en la campaña';
  end if;

  -- Decide el máster: lo que no es hablar o pensar, le espera.
  pide := tipo not in ('pensamiento', 'charla');

  if pide and (select count(*) from public.publicaciones where jugador_id = p_jugador and estado in ('pendiente', 'espera')) >= 15 then
    raise exception 'Ya tienes 15 cosas esperando al máster';
  end if;
  if (select count(*) from public.publicaciones where jugador_id = p_jugador and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Demasiadas publicaciones seguidas: espera unos minutos';
  end if;

  insert into public.publicaciones (canal_id, jugador_id, autor, tipo, texto, destinatario, privado, estado, origen)
  values (p_canal, p_jugador, left(public.nombre_pj(p_jugador), 80), tipo, txt, p_destinatario,
          coalesce(p_privado, false), case when pide then 'pendiente' else 'libre' end, 'web')
  returning id into nuevo;
  return nuevo;
end;
$$;

-- El jugador tira lo que le ha pedido el máster. La original vuelve a la cola.
create or replace function public.tirar_peticion(p_jugador text, p_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  p    public.publicaciones;
  t    record;
begin
  select * into p from public.publicaciones where id = p_id for update;
  if not found or p.tipo <> 'peticion' or p.para is distinct from p_jugador
     or public.campana_de_canal(p.canal_id) <> camp then
    raise exception 'Esa tirada no es tuya';
  end if;
  if p.tirada is not null then
    raise exception 'Ya la has tirado';
  end if;
  select * into t from public.hacer_tirada(p_jugador, p.que, p.modo, p.extra);
  update public.publicaciones set
    habilidad = t.nombre, dado = t.dado, bono = t.bono, dados = t.dados, tirada = t.total, tirada_at = now(),
    resolucion_a_discord = not p.privado and exists (select 1 from public.canales_discord where canal_id = p.canal_id)
  where id = p_id;

  -- Sin más tiradas pendientes, la original vuelve al máster.
  if not exists (select 1 from public.publicaciones
                 where responde_a = p.responde_a and tipo = 'peticion' and tirada is null and id <> p_id) then
    update public.publicaciones set estado = 'pendiente' where id = p.responde_a and estado = 'espera';
  end if;
end;
$$;

-- Avisos del jugador: tiradas que le esperan y la última respuesta del máster.
create or replace function public.mis_avisos(p_jugador text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'tiradas', (select count(*) from public.publicaciones where para = p_jugador and tipo = 'peticion' and tirada is null),
    'resuelta_at', (select max(greatest(resuelta_at, case when tipo in ('peticion', 'narracion') then created_at end))
                    from public.publicaciones
                    where (jugador_id = p_jugador or destinatario = p_jugador or para = p_jugador)
                      and (resuelta_at is not null or tipo in ('peticion', 'narracion')))
  );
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
        'para', p.para, 'para_nombre', case when p.para is not null then public.nombre_pj(p.para) end,
        'responde_a', p.responde_a,
        'responde_a_autor', o.autor, 'responde_a_texto', left(o.texto, 140),
        'habilidad', p.habilidad, 'tirada', p.tirada, 'que', p.que, 'modo', p.modo, 'dado', p.dado,
        'bono', p.bono, 'extra', p.extra, 'dados', to_jsonb(p.dados),
        -- La CD de una petición es secreta hasta que el máster cierra el asunto (o la enseña).
        'cd', case when p.tipo <> 'peticion' or p.cd_visible or o.estado in ('resuelta', 'rechazada', 'vista') then p.cd end,
        'cd_visible', p.cd_visible,
        'privado', p.privado, 'estado', p.estado,
        'resultado', p.resultado, 'respuesta_dm', p.respuesta_dm, 'efectos', p.efectos, 'origen', p.origen,
        'created_at', p.created_at, 'resuelta_at', p.resuelta_at
      ) as x
      from public.publicaciones p
      left join public.jugadores j on j.id = p.jugador_id
      left join public.publicaciones o on o.id = p.responde_a
      where p.canal_id = p_canal
        and (p_antes is null or p.id < p_antes)
        and (not p.privado or p.jugador_id = p_jugador or p.para = p_jugador)
      order by p.id desc
      limit 60
    ) s
  ), '[]'::jsonb);
end;
$$;

-- -------------------------------------------------------------- máster ----

-- Pide una tirada a quien escribió (o al destinatario). La CD puede ir oculta.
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
  select * into o from public.publicaciones where id = p_publicacion for update;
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
  -- Que se pueda tirar de verdad (sin rangos, sin ficha…): mejor saberlo ya.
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

-- Contestar sin cerrar: una narración que cuelga de la publicación.
create or replace function public.contestar_publicacion(p_publicacion bigint, p_texto text, p_autor text default 'El máster')
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  o     public.publicaciones;
  nuevo bigint;
begin
  select * into o from public.publicaciones where id = p_publicacion;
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

-- Resolver: como antes, más 'vista' (sin más: sin sello ni mensaje) y lo que
-- espera una tirada (el máster puede cerrarlo sin esperar).
drop function if exists public.resolver_publicacion(bigint, text, text, text, jsonb, int);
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
  if p_estado not in ('resuelta', 'rechazada', 'vista') then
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
  if p.estado not in ('libre', 'pendiente', 'espera') then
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
    cd           = coalesce(p_cd, cd),
    resuelta_at  = now(),
    resolucion_a_discord = p_estado <> 'vista' and not p.privado
                           and exists (select 1 from public.canales_discord where canal_id = p.canal_id)
  where id = p_id;

  -- Las peticiones que quedasen sin tirar ya no tienen sentido.
  delete from public.publicaciones where responde_a = p_id and tipo = 'peticion' and tirada is null;
end;
$$;

-- --------------------------------------------------------------- permisos --
revoke execute on function public.tirar_peticion(text, bigint) from public;
revoke execute on function public.mis_avisos(text) from public;
revoke execute on function public.pedir_tirada(bigint, text, text, text, int, int, boolean, text) from public, anon;
revoke execute on function public.contestar_publicacion(bigint, text, text) from public, anon;
revoke execute on function public.resolver_publicacion(bigint, text, text, text, jsonb, int) from public, anon;
revoke execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean) from public;
revoke execute on function public.get_cronica(text, bigint, bigint) from public;

grant execute on function public.tirar_peticion(text, bigint) to anon, authenticated;
grant execute on function public.mis_avisos(text) to anon, authenticated;
grant execute on function public.pedir_tirada(bigint, text, text, text, int, int, boolean, text) to authenticated;
grant execute on function public.contestar_publicacion(bigint, text, text) to authenticated;
grant execute on function public.resolver_publicacion(bigint, text, text, text, jsonb, int) to authenticated;
grant execute on function public.publicar(text, bigint, text, text, text, text, text, int, boolean, boolean) to anon, authenticated;
grant execute on function public.get_cronica(text, bigint, bigint) to anon, authenticated;
