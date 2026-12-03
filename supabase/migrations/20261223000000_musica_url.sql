-- =============================================================================
-- La Hermandad del Alba · arreglo: la música del canal no se podía guardar
--
--   El check de 20261209000000_musica.sql usaba [^\s]{5,500}, y Postgres no
--   admite repeticiones de más de 255: fallaba con cualquier enlace («invalid
--   repetition count(s)»). Ahora: https:// sin espacios y como mucho 500 caracteres.
--
-- Va después de 20261222000000_foundry_conservar.sql. Idempotente.
-- =============================================================================

alter table public.canales drop constraint if exists canales_musica;
alter table public.canales add constraint canales_musica
  check (musica ~ '^https://\S+$' and char_length(musica) between 13 and 500);
