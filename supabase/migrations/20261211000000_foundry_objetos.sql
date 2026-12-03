-- =============================================================================
-- La Hermandad del Alba · objetos que van a Foundry con sus estadísticas
--
--   · `inventario.ingles`: el nombre inglés del objeto base (lo pone el
--     selector del Manual básico: «Longsword»). El módulo de Foundry busca el
--     objeto en los compendios (por el nombre español traducido con Babele, y si
--     no, por este) y lo crea copiándolo, con todas sus estadísticas.
--   · El trigger que llena la cola de Foundry manda también `ingles`.
--
-- Va después de 20261210000000_push.sql. Idempotente.
-- =============================================================================

alter table public.inventario add column if not exists ingles text check (char_length(ingles) <= 120);

create or replace function public.inventario_a_foundry()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.foundry_cola
    where op = 'crear_objeto' and aplicada_at is null and (datos ->> 'inventario_id')::bigint = old.id;
    if old.foundry_item_id is not null then
      perform public.foundry_encolar(old.jugador_id, 'borrar_objeto', jsonb_build_object('foundry_item_id', old.foundry_item_id));
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.visible and new.foundry_item_id is null then
      perform public.foundry_encolar(new.jugador_id, 'crear_objeto',
        jsonb_build_object('inventario_id', new.id, 'item', new.item, 'cantidad', new.cantidad, 'notas', new.notas, 'ingles', new.ingles));
    end if;
    return new;
  end if;

  -- UPDATE
  if public.desde_foundry() then
    return new;
  end if;

  -- Cambia de dueño, o se oculta: fuera del actor que lo tenía.
  if new.foundry_item_id is not null and (new.jugador_id <> old.jugador_id or not new.visible) then
    perform public.foundry_encolar(old.jugador_id, 'borrar_objeto', jsonb_build_object('foundry_item_id', new.foundry_item_id));
    new.foundry_item_id := null;
  elsif new.foundry_item_id is not null and (new.item is distinct from old.item or new.cantidad is distinct from old.cantidad) then
    delete from public.foundry_cola
    where op = 'cambiar_objeto' and aplicada_at is null and datos ->> 'foundry_item_id' = new.foundry_item_id;
    perform public.foundry_encolar(new.jugador_id, 'cambiar_objeto',
      jsonb_build_object('foundry_item_id', new.foundry_item_id, 'item', new.item, 'cantidad', new.cantidad));
    return new;
  end if;

  if new.foundry_item_id is null then
    delete from public.foundry_cola
    where op = 'crear_objeto' and aplicada_at is null and (datos ->> 'inventario_id')::bigint = new.id;
    if new.visible then
      perform public.foundry_encolar(new.jugador_id, 'crear_objeto',
        jsonb_build_object('inventario_id', new.id, 'item', new.item, 'cantidad', new.cantidad, 'notas', new.notas, 'ingles', new.ingles));
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists inventario_a_foundry on public.inventario;
create trigger inventario_a_foundry before insert or update or delete on public.inventario
  for each row execute function public.inventario_a_foundry();

