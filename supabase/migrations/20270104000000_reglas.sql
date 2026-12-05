-- =============================================================================
-- La Hermandad del Alba · reglas
--
--   · Apartados de reglas de la campaña que escribe el máster (título y texto
--     con el formato de Discord), en el orden que él elija.
--   · El jugador lee los visibles con get_reglas. Los ocultos son borradores.
--
-- Va después de 20270103000000_imagenes_despues.sql. Idempotente.
-- =============================================================================

create table if not exists public.reglas (
  id          bigint generated always as identity primary key,
  campana_id  text not null references public.campanas (id) on delete cascade,
  titulo      text not null check (char_length(titulo) between 1 and 120),
  texto       text not null default '' check (char_length(texto) <= 20000),
  orden       int not null default 0,
  visible     boolean not null default false,
  updated_at  timestamptz not null default now()
);
create index if not exists reglas_campana on public.reglas (campana_id, orden);

alter table public.reglas enable row level security;
drop policy if exists "master de campana" on public.reglas;
create policy "master de campana" on public.reglas for all to authenticated
  using (public.es_master_de(campana_id))
  with check (public.es_master_de(campana_id));

create or replace function public.reglas_tocadas()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists reglas_tocadas on public.reglas;
create trigger reglas_tocadas before update on public.reglas
  for each row execute function public.reglas_tocadas();

-- Lo que lee el jugador: los apartados visibles de su campaña, en orden.
create or replace function public.get_reglas(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'titulo', r.titulo, 'texto', r.texto, 'updated_at', r.updated_at)
                     order by r.orden, r.id)
    from public.reglas r
    where r.campana_id = camp and r.visible
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.get_reglas(text) from public;
grant execute on function public.get_reglas(text) to anon, authenticated;
