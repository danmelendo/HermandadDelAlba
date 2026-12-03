-- =============================================================================
-- La Hermandad del Alba · música de ambiente por canal
--
--   · `canales.musica`: una URL de audio (mp3/ogg…) o de YouTube que el máster
--     pone en Conexiones. En la app, quien quiera la enciende (nunca suena sola).
--
-- Va después de 20261208000000_hilos.sql. Idempotente.
-- =============================================================================

alter table public.canales add column if not exists musica text;
do $$
begin
  alter table public.canales add constraint canales_musica check (musica ~ '^https://[^\s]{5,500}$');
exception when duplicate_object then null;
end $$;
