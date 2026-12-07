-- Imágenes en el trasfondo de la ficha.
--
--   · La ficha (JSON) no guarda la imagen: guarda una línea `![pie](imagen:12)`
--     y la imagen va aquí, como data URL (la reduce el navegador al subirla).
--   · Las sube el máster desde el editor del despacho; el jugador las ve en su
--     ficha (`get_imagen_ficha`, solo las suyas).
--   · Tabla nueva de la Hermandad en la base compartida: Roleros no la usa.
-- Idempotente.

create table if not exists public.fichas_imagenes (
  id          bigint generated always as identity primary key,
  jugador_id  text not null references public.jugadores (id) on delete cascade,
  imagen      text not null check (left(imagen, 40) ~ '^data:image/(jpeg|png|webp);base64,' and octet_length(imagen) <= 900000),
  ancho       int check (ancho between 1 and 4000),
  alto        int check (alto between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index if not exists fichas_imagenes_jugador on public.fichas_imagenes (jugador_id);
alter table public.fichas_imagenes enable row level security;
drop policy if exists "master de campana" on public.fichas_imagenes;
create policy "master de campana" on public.fichas_imagenes for select to authenticated
  using (public.es_master_de(public.campana_de(jugador_id)));

-- El máster sube una imagen para la ficha de un jugador (o PNJ). Devuelve su id.
create or replace function public.subir_imagen_ficha(p_jugador text, p_imagen text, p_ancho int, p_alto int)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_id bigint;
begin
  if not public.es_master_de(public.campana_de(p_jugador)) then
    raise exception 'Jugador desconocido';
  end if;
  if (select count(*) from public.fichas_imagenes where jugador_id = p_jugador) >= 40 then
    raise exception 'Esta ficha ya tiene 40 imágenes';
  end if;
  insert into public.fichas_imagenes (jugador_id, imagen, ancho, alto)
  values (p_jugador, p_imagen, p_ancho, p_alto)
  returning id into v_id;
  return v_id;
end;
$$;

-- El jugador ve las de su ficha. Con ficha secreta (Roleros), solo las que salen en
-- su trasfondo y si lo tiene revelado.
create or replace function public.get_imagen_ficha(p_jugador text, p_id bigint)
returns text
language plpgsql stable security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.jugadores where id = p_jugador and activo) then
    raise exception 'Jugador desconocido';
  end if;
  if public.ficha_secreta(p_jugador) and not (
    public.revelado(p_jugador, 'trasfondo')
    and exists (select 1 from public.fichas f where f.jugador_id = p_jugador and f.asignada
                and position('(imagen:' || p_id || ')' in coalesce(f.datos ->> 'trasfondo', '')) > 0)
  ) then
    return null;
  end if;
  return (select imagen from public.fichas_imagenes where id = p_id and jugador_id = p_jugador);
end;
$$;

revoke execute on function public.subir_imagen_ficha(text, text, int, int) from public, anon;
grant execute on function public.subir_imagen_ficha(text, text, int, int) to authenticated;
revoke execute on function public.get_imagen_ficha(text, bigint) from public;
grant execute on function public.get_imagen_ficha(text, bigint) to anon, authenticated;
