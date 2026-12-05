-- =============================================================================
-- La Hermandad del Alba · imágenes en lo ya publicado
--
--   · El jugador puede añadir imágenes a una publicación suya escrita en la app
--     aunque sea vieja (antes, solo en la media hora siguiente). Igual que al
--     publicar: esperan al máster y, aprobadas, salen en Discord.
--   · Siguen los límites: 4 por publicación, 10 esperando y 20 al día.
--
-- Va después de 20270102000000_pnj_hablan.sql. Idempotente.
-- Redefine adjuntar_imagen (de 20261221000000_imagenes.sql).
-- =============================================================================

create or replace function public.adjuntar_imagen(p_jugador text, p_publicacion bigint, p_imagen text, p_ancho int default null, p_alto int default null)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  camp  text := public.campana_asincrona(p_jugador);
  p     public.publicaciones;
  nuevo bigint;
begin
  select * into p from public.publicaciones where id = p_publicacion;
  if not found or p.jugador_id is distinct from p_jugador or p.origen <> 'web'
     or p.tipo = 'peticion' or public.campana_de_canal(p.canal_id) <> camp then
    raise exception 'Publicación desconocida';
  end if;
  if coalesce(left(p_imagen, 40), '') !~ '^data:image/(jpeg|png|webp);base64,' or octet_length(p_imagen) > 900000 then
    raise exception 'La imagen no vale (JPEG, PNG o WebP, y menos de 900 KB)';
  end if;
  if (select count(*) from public.imagenes_pub where publicacion_id = p.id and estado <> 'rechazada') >= 4 then
    raise exception 'Como mucho, cuatro imágenes por publicación';
  end if;
  if (select count(*) from public.imagenes_pub where jugador_id = p_jugador and estado = 'pendiente') >= 10 then
    raise exception 'Ya tienes 10 imágenes esperando al máster';
  end if;
  if (select count(*) from public.imagenes_pub where jugador_id = p_jugador and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Demasiadas imágenes hoy: espera a mañana';
  end if;

  insert into public.imagenes_pub (publicacion_id, canal_id, jugador_id, imagen, ancho, alto, estado)
  values (p.id, p.canal_id, p_jugador, p_imagen, p_ancho, p_alto, 'pendiente')
  returning id into nuevo;
  return nuevo;
end;
$$;
revoke execute on function public.adjuntar_imagen(text, bigint, text, int, int) from public;
grant execute on function public.adjuntar_imagen(text, bigint, text, int, int) to anon, authenticated;
