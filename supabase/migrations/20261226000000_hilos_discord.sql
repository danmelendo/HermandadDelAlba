-- =============================================================================
-- La Hermandad del Alba · hilos de verdad en Discord
--
--   Las respuestas a un hilo de la app (respuestas, peticiones de tirada, sus
--   resultados, imágenes y la resolución) salen en Discord dentro de un hilo
--   abierto sobre el mensaje de la raíz, no sueltas en el canal. Lo que se
--   escribe en Discord dentro de ese hilo entra en la app como respuesta.
--
--   · publicaciones.discord_hilo: en la raíz, el id del hilo de Discord (el
--     mismo que el del mensaje de la raíz).
--   · publicaciones.discord_hilo_leido: el último mensaje del hilo ya leído.
--   · discord_en_hilo: qué mensajes de la web salieron dentro de un hilo (para
--     editarlos o borrarlos hace falta decirle a Discord en qué hilo están).
--     Solo la usa la Edge Function (sin políticas).
--
-- Va después de 20261225000000_editar_publicaciones.sql. Idempotente.
-- =============================================================================

alter table public.publicaciones add column if not exists discord_hilo text;
alter table public.publicaciones add column if not exists discord_hilo_leido text;
create index if not exists publicaciones_discord_hilo on public.publicaciones (discord_hilo) where discord_hilo is not null;

create table if not exists public.discord_en_hilo (
  message_id text primary key,
  hilo       text not null,
  created_at timestamptz not null default now()
);
alter table public.discord_en_hilo enable row level security;
