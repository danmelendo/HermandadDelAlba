-- =============================================================================
-- PG ocultos: con el módulo de Foundry «PF1 PG ocultos» (pf1-hide-player-hp),
-- el jugador no ve sus PG actuales en Foundry, sino la estimación de Health
-- Estimate («Malherido») y el máximo. Para que la app no los delate,
-- hermandad-sync (1.6.0, foundry/src/pg.ts) sube la ficha de esos personajes
-- con `pg.oculto = true` y la estimación en `pg.estimacion` ({texto, color}).
--
-- get_ficha_revelada es la de siempre (la de 20261202000000_cronica_tablon_foundry.sql),
-- y además, si la ficha trae `pg.oculto`, le quita al jugador `pg.actual` (y los
-- temporales y el no letal, si algún día viajan). El máster lee la tabla y lo ve todo.
--
-- Solo lo escribe el módulo: importar_foundry rechaza a los personajes vinculados
-- con Foundry, y el editor del despacho conserva las claves de `pg` que no conoce.
-- La función es compartida con Roleros, donde ninguna ficha lleva `pg.oculto`.
-- =============================================================================

create or replace function public.get_ficha_revelada(p_jugador text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  d jsonb;
  r jsonb := '{}'::jsonb;
  p text[];
  v jsonb;
  i int;
begin
  if exists (
    select 1
    from public.cuestionario_preg q
    join public.jugadores j on j.id = p_jugador and j.campana_id = q.campana_id
    where q.activa
      and not exists (select 1 from public.cuestionario_resp c where c.jugador_id = p_jugador and c.pregunta_id = q.id)
  ) then
    return null;
  end if;

  select datos into d from public.fichas where jugador_id = p_jugador and asignada;
  if d is null then
    return null;
  end if;

  -- PG ocultos en Foundry: el jugador ve la estimación y el máximo, no la cifra.
  if jsonb_typeof(d -> 'pg') = 'object' and (d -> 'pg' -> 'oculto') = 'true'::jsonb then
    d := jsonb_set(d, '{pg}', (d -> 'pg') - 'actual' - 'temp' - 'no_letal' - 'offset');
  end if;

  if exists (select 1 from public.jugadores j join public.campanas c on c.id = j.campana_id
             where j.id = p_jugador and j.activo and not c.ficha_secreta) then
    return d;
  end if;

  for p in
    select string_to_array(campo_path, '.') from public.ficha_revelado where jugador_id = p_jugador
    union all
    select array['pg']
  loop
    v := d #> p;
    continue when v is null;
    for i in 1 .. coalesce(array_length(p, 1), 0) - 1 loop
      if jsonb_typeof(r #> p[1:i]) is distinct from 'object' then
        r := jsonb_set(r, p[1:i], '{}'::jsonb, true);
      end if;
    end loop;
    r := jsonb_set(r, p, v, true);
  end loop;

  return r;
end;
$$;

revoke all on function public.get_ficha_revelada(text) from public;
grant execute on function public.get_ficha_revelada(text) to anon, authenticated;
