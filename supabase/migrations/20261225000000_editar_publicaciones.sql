-- =============================================================================
-- La Hermandad del Alba · editar lo publicado (erratas)
--
--   · El jugador edita el texto de lo suyo que escribió en la app (no lo que
--     escribió en Discord: eso no se puede tocar desde aquí).
--   · El máster edita el texto de cualquier publicación de su campaña.
--   · `editada_at`: cuándo se editó (la app pone «editado»).
--   · `editar_discord`: el mensaje ya está en Discord y hay que cambiarlo allí
--     (lo hace la función discord, paso «ediciones»). Si era solo una imagen y
--     ahora tiene texto, el texto sale como mensaje nuevo.
--
-- Va después de 20261224000000_objetos_a_foundry.sql. Idempotente.
-- Redefine publicacion_json (de 20261221000000_imagenes.sql) para dar editada_at.
-- =============================================================================

alter table public.publicaciones add column if not exists editada_at timestamptz;
alter table public.publicaciones add column if not exists editar_discord boolean not null default false;

/* El cambio en sí, común al jugador y al máster. */
create or replace function public.poner_texto_publicacion(p public.publicaciones, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  txt text := btrim(coalesce(p_texto, ''));
  a_discord_ya boolean;
begin
  if char_length(txt) not between 1 and 4000 then
    raise exception 'El texto tiene que tener entre 1 y 4000 caracteres';
  end if;
  if txt = p.texto then
    return;
  end if;
  -- Solo una imagen («…»), sin mensaje en Discord: el texto nuevo sale como mensaje.
  a_discord_ya := p.discord_id is null and p.texto = '…' and txt <> '…' and p.origen <> 'discord' and not p.privado
                  and exists (select 1 from public.canales_discord where canal_id = p.canal_id);
  update public.publicaciones set
    texto = txt,
    editada_at = now(),
    editar_discord = editar_discord or (p.discord_id is not null and p.origen <> 'discord'),
    a_discord = a_discord or a_discord_ya
  where id = p.id;
  if p.discord_id is not null and p.origen <> 'discord' then
    perform public.avisar_discord();
  end if;
end;
$$;

create or replace function public.editar_publicacion(p_jugador text, p_id bigint, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  p    public.publicaciones;
begin
  select * into p from public.publicaciones where id = p_id for update;
  if not found or p.jugador_id is distinct from p_jugador or p.tipo = 'peticion'
     or public.campana_de_canal(p.canal_id) is distinct from camp then
    raise exception 'Ese mensaje no lo puedes editar';
  end if;
  if p.origen = 'discord' then
    raise exception 'Lo escribiste en Discord: corrígelo allí';
  end if;
  perform public.poner_texto_publicacion(p, p_texto);
end;
$$;

create or replace function public.editar_publicacion_master(p_id bigint, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p public.publicaciones;
begin
  select * into p from public.publicaciones where id = p_id for update;
  if not found or not public.es_master_de(public.campana_de_canal(p.canal_id)) then
    raise exception 'Ese mensaje no lo puedes editar';
  end if;
  perform public.poner_texto_publicacion(p, p_texto);
end;
$$;

revoke execute on function public.poner_texto_publicacion(public.publicaciones, text) from public, anon, authenticated;
revoke execute on function public.editar_publicacion(text, bigint, text) from public;
grant execute on function public.editar_publicacion(text, bigint, text) to anon, authenticated;
revoke execute on function public.editar_publicacion_master(bigint, text) from public, anon;
grant execute on function public.editar_publicacion_master(bigint, text) to authenticated;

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
    'created_at', p.created_at, 'resuelta_at', p.resuelta_at, 'editada_at', p.editada_at,
    -- En la raíz de un hilo: ¿ha intervenido ya el máster? (si no, al jugador no se le dice «Espera al máster»)
    'master_dentro', case when p.responde_a is null then exists (select 1 from public.publicaciones h where h.responde_a = p.id and h.origen = 'master') end,
    'imagenes', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'estado', i.estado, 'ancho', i.ancho, 'alto', i.alto) order by i.id)
      from public.imagenes_pub i
      where i.publicacion_id = p.id and (i.estado = 'aprobada' or i.jugador_id = p_jugador)
    ), '[]'::jsonb),
    'imagenes_en_espera', (
      select count(*) from public.imagenes_pub i
      where i.publicacion_id = p.id and i.estado = 'pendiente' and i.jugador_id is distinct from p_jugador
    )
  );
$$;
