-- =============================================================================
-- La Hermandad del Alba · compendio de reglas
--
--   · `categoria`: agrupa los apartados en el índice (Combate, Magia…).
--   · `clave`: los apartados del compendio de PF1e (ficheros de reglas/ del repo)
--     se suben con scripts/reglas-subir.mjs y se reconocen por ella; los que
--     escribe el máster a mano no la llevan y el script no los toca.
--
-- Va después de 20270104000000_reglas.sql. Idempotente.
-- Redefine get_reglas.
-- =============================================================================

alter table public.reglas add column if not exists categoria text check (char_length(categoria) <= 60);
alter table public.reglas add column if not exists clave text check (clave ~ '^[a-z0-9-]{1,80}$');
create unique index if not exists reglas_clave on public.reglas (campana_id, clave) where clave is not null;

create or replace function public.get_reglas(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'titulo', r.titulo, 'texto', r.texto, 'categoria', r.categoria,
                                        'updated_at', r.updated_at)
                     order by r.orden, r.id)
    from public.reglas r
    where r.campana_id = camp and r.visible
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.get_reglas(text) from public;
grant execute on function public.get_reglas(text) to anon, authenticated;
