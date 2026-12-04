-- =============================================================================
-- La Hermandad del Alba · Codex: los permisos de Foundry no dan lectura en la app
--
--   Un diario de Foundry con el permiso por defecto en Observador (lo normal al
--   duplicarlo) salía a todos los jugadores. En la app lee quien lleva el objeto
--   en el petate, a quien se lo marca el máster en el catálogo o quien está
--   invitado a una lectura compartida. lectores_foundry queda como dato para el
--   máster (desde el módulo 1.4.1, solo los permisos dados a cada jugador).
--
-- Va después de 20261230000000_codex_lectura.sql. Idempotente.
-- Redefine codex_puede_leer (de 20261230000000_codex_lectura.sql).
-- =============================================================================

create or replace function public.codex_puede_leer(p_jugador text, d public.codex_documentos)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.codex_lectores l where l.documento_id = d.id and l.jugador_id = p_jugador)
      or exists (select 1 from public.inventario i where i.jugador_id = p_jugador and i.visible and i.codex_id = d.id)
      -- Invitado a una lectura compartida que sigue viva.
      or exists (select 1 from public.codex_lecturas l where l.documento_id = d.id and p_jugador = any (l.invitados)
                 and public.codex_lectura_viva(l));
$$;
revoke execute on function public.codex_puede_leer(text, public.codex_documentos) from public, anon, authenticated;
