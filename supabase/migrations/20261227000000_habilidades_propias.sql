-- =============================================================================
-- La Hermandad del Alba · habilidades propias de Foundry
--
--   pf1 deja crear habilidades a mano («Ligar»). El conversor nuevo las trae
--   como habilidades.propia-<nombre> (con su nombre, atributo, rangos y total)
--   y marca la ficha con `conversor` = 2. El módulo viejo (hasta 1.2.1) no las
--   trae: mientras llegue una ficha sin esa marca, fusionar_ficha_foundry
--   conserva las habilidades propias que ya había.
--
-- Va después de 20261226000000_hilos_discord.sql. Idempotente.
-- Redefine fusionar_ficha_foundry (de 20261222000000_foundry_conservar.sql).
-- =============================================================================

create or replace function public.fusionar_ficha_foundry(viejo jsonb, nuevo jsonb)
returns jsonb
language plpgsql immutable set search_path = public
as $f$
declare
  r      jsonb := coalesce(viejo, '{}') || coalesce(nuevo, '{}');
  lista  text;
  k      text;
  item   jsonb;
  antes  text;
  ahora  text;
begin
  if coalesce(nuevo -> 'raciales', '{}') = '{}' and jsonb_typeof(viejo -> 'raciales') = 'object' and viejo -> 'raciales' <> '{}' then
    r := jsonb_set(r, '{raciales}', viejo -> 'raciales');
  end if;
  foreach lista in array array['raciales', 'rasgos', 'dotes', 'conjuros'] loop
    continue when jsonb_typeof(r -> lista) <> 'object' or jsonb_typeof(viejo -> lista) <> 'object';
    for k, item in select * from jsonb_each(r -> lista) loop
      ahora := item ->> 'texto';
      antes := viejo -> lista -> k ->> 'texto';
      -- El corte del módulo viejo: 399 caracteres y «…» (400 justos). No se compara
      -- el principio: el módulo viejo deja los metros «(9 m)» que el nuevo quita.
      if char_length(ahora) = 400 and ahora like '%…' and antes is not null and antes not like '%…' then
        r := jsonb_set(r, array[lista, k, 'texto'], to_jsonb(antes));
      end if;
    end loop;
  end loop;
  -- Habilidades propias («Ligar»): el conversor viejo no las trae.
  if coalesce(nuevo ->> 'conversor', '') !~ '^\d+$' or (nuevo ->> 'conversor')::int < 2 then
    if jsonb_typeof(viejo -> 'habilidades') = 'object' and jsonb_typeof(r -> 'habilidades') = 'object' then
      for k, item in select * from jsonb_each(viejo -> 'habilidades') where key like 'propia-%' loop
        if not (r -> 'habilidades') ? k then
          r := jsonb_set(r, array['habilidades', k], item);
        end if;
      end loop;
    end if;
    -- La marca se queda la que hubiera (el || ya la conserva).
  end if;
  return r;
end;
$f$;
