-- =============================================================================
-- La Hermandad del Alba · Codex: el permiso dado en Foundry vuelve a dar lectura
--
--   Desde el módulo 1.4.1, lectores_foundry solo trae los jugadores a los que el
--   máster ha dado permiso en el diario uno a uno (Observador o más); el permiso
--   por defecto (el de los duplicados, que salía a todos) no cuenta. Así que
--   vuelve a dar lectura en la app, además del petate, la casilla del catálogo
--   y la lectura compartida.
--
-- Va después de 20261231000000_codex_sin_permisos_foundry.sql. Idempotente.
-- Redefine codex_puede_leer.
-- =============================================================================

create or replace function public.codex_puede_leer(p_jugador text, d public.codex_documentos)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_jugador = any (d.lectores_foundry)
      or exists (select 1 from public.codex_lectores l where l.documento_id = d.id and l.jugador_id = p_jugador)
      or exists (select 1 from public.inventario i where i.jugador_id = p_jugador and i.visible and i.codex_id = d.id)
      -- Invitado a una lectura compartida que sigue viva.
      or exists (select 1 from public.codex_lecturas l where l.documento_id = d.id and p_jugador = any (l.invitados)
                 and public.codex_lectura_viva(l));
$$;
revoke execute on function public.codex_puede_leer(text, public.codex_documentos) from public, anon, authenticated;
