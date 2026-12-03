-- =============================================================================
-- La Hermandad del Alba · cofres de Foundry (módulo «HDA · Espacios» + Item Piles)
--
--   · En Foundry, cada habitación de la sede (espacios-hda) tiene su almacén:
--     un actor de Item Piles (vault) con monedas y objetos. Ahí guardan los
--     personajes su dinero.
--   · El módulo hermandad-sync sube cada almacén (foundry_cofres): su nombre,
--     la habitación, el oro en po, las monedas, los objetos y los actores de
--     Foundry que tienen acceso (el personaje de la habitación, el dueño y los
--     de la lista de acceso del almacén).
--   · El jugador ve los cofres a los que tiene acceso su personaje
--     (get_mis_cofres), en la pestaña Equipo. Solo lectura: se mueven en Foundry.
--
-- Va después de 20261213000000_novedades.sql. Idempotente.
-- =============================================================================

create table if not exists public.cofres (
  actor_id    text primary key check (actor_id ~ '^[A-Za-z0-9.]{1,80}$'),
  campana_id  text not null references public.campanas (id) on delete cascade,
  nombre      text not null,
  espacio     text,                         -- la habitación (espacios-hda)
  oro         numeric(14, 2) not null default 0,
  objetos     jsonb not null default '[]',  -- [{id, item, cantidad, notas, dentro?}]
  actores     text[] not null default '{}', -- actores de Foundry con acceso
  visto_at    timestamptz not null default now()
);
alter table public.cofres enable row level security;
drop policy if exists "master de campana" on public.cofres;
create policy "master de campana" on public.cofres for all to authenticated
  using (public.es_master_de(campana_id)) with check (public.es_master_de(campana_id));

-- El módulo manda TODOS los almacenes de una vez: los que ya no están se borran.
create or replace function public.foundry_cofres(p_clave text, p_cofres jsonb)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.foundry_campana(p_clave);
  c    jsonb;
  ids  text[] := '{}';
begin
  if jsonb_typeof(p_cofres) <> 'array' or jsonb_array_length(p_cofres) > 200 or pg_column_size(p_cofres) > 1000000 then
    raise exception 'Cofres no válidos';
  end if;
  for c in select * from jsonb_array_elements(p_cofres) loop
    continue when coalesce(c ->> 'id', '') !~ '^[A-Za-z0-9.]{1,80}$';
    continue when jsonb_typeof(coalesce(c -> 'objetos', '[]')) <> 'array' or jsonb_array_length(coalesce(c -> 'objetos', '[]')) > 500;
    ids := ids || (c ->> 'id');
    insert into public.cofres (actor_id, campana_id, nombre, espacio, oro, objetos, actores, visto_at)
    values (
      c ->> 'id', camp,
      left(coalesce(nullif(btrim(c ->> 'nombre'), ''), 'Cofre'), 80),
      left(nullif(btrim(coalesce(c ->> 'espacio', '')), ''), 80),
      least(greatest(coalesce((c ->> 'oro')::numeric, 0), 0), 100000000),
      coalesce(c -> 'objetos', '[]'),
      coalesce(array(select left(x, 40) from jsonb_array_elements_text(coalesce(c -> 'actores', '[]')) x limit 20), '{}'),
      now())
    on conflict (actor_id) do update set
      campana_id = excluded.campana_id, nombre = excluded.nombre, espacio = excluded.espacio, oro = excluded.oro,
      objetos = excluded.objetos, actores = excluded.actores, visto_at = now();
  end loop;
  delete from public.cofres where campana_id = camp and not actor_id = any (ids);
  return cardinality(ids);
end;
$$;

-- Los cofres a los que tiene acceso el personaje del jugador.
create or replace function public.get_mis_cofres(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.actor_id, 'nombre', c.nombre, 'espacio', c.espacio, 'oro', c.oro, 'objetos', c.objetos,
      'compartido', (select count(distinct a.jugador_id) from public.foundry_actores a
                     where a.actor_id = any (c.actores) and a.jugador_id is not null) > 1,
      'visto_at', c.visto_at
    ) order by c.nombre)
    from public.cofres c
    where c.campana_id = camp
      and exists (select 1 from public.foundry_actores a where a.jugador_id = p_jugador and a.actor_id = any (c.actores))
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.foundry_cofres(text, jsonb) from public;
revoke execute on function public.get_mis_cofres(text) from public;
grant execute on function public.foundry_cofres(text, jsonb) to anon, authenticated;
grant execute on function public.get_mis_cofres(text) to anon, authenticated;
