-- =============================================================================
-- La Hermandad del Alba · fichas de PNJ
--
--   · `jugadores.pnj`: la ficha es de un PNJ que lleva el máster. No sale en la
--     portada ni en «con quién»; en el despacho va tras el botón «PNJs».
--     La tabla es compartida con Roleros: allí la columna no se usa (falso).
--
-- Va después de 20261219000000_sumar_al_hilo.sql. Idempotente.
-- =============================================================================

alter table public.jugadores add column if not exists pnj boolean not null default false;
