-- =============================================================================
-- La Hermandad del Alba · escenas de los canales
--
--   · `canales.escena`: la ilustración que encabeza el canal en la crónica
--     ('sala' = la sala común, 'mercado', 'entrenamiento'). Las imágenes van
--     con la app (src/assets/escenas); aquí solo se elige cuál.
--   · Canal nuevo «Entrenamiento» (la sala de armas de la sede).
--
-- Va después de 20261203000000_tiradas.sql. Idempotente.
-- =============================================================================

alter table public.canales add column if not exists escena text;
do $$
begin
  alter table public.canales add constraint canales_escena check (escena in ('sala', 'mercado', 'entrenamiento'));
exception when duplicate_object then null;
end $$;

update public.canales set escena = 'sala'
where campana_id = 'hermandad-del-alba' and escena is null and nombre in ('General', 'Tablón');
update public.canales set escena = 'mercado'
where campana_id = 'hermandad-del-alba' and escena is null and nombre = 'Mercado';

insert into public.canales (campana_id, nombre, descripcion, orden, escena)
select 'hermandad-del-alba', 'Entrenamiento', 'La sala de armas: práctica, duelos amistosos y maestros.', 4, 'entrenamiento'
where not exists (select 1 from public.canales where campana_id = 'hermandad-del-alba' and nombre = 'Entrenamiento');
