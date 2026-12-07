-- =============================================================================
-- La Hermandad del Alba · tirar_peticion devuelve lo que ha salido
--
--   La app enseña la tirada con una animación (el d20 que se toca, rueda y se
--   para): necesita el resultado en la misma llamada. La tirada sigue haciéndose
--   aquí, en el servidor; la animación solo la enseña.
--
-- Va después de 20261217000000_decide_el_master.sql. Idempotente.
-- =============================================================================

drop function if exists public.tirar_peticion(text, bigint);
create function public.tirar_peticion(p_jugador text, p_id bigint)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
  p    public.publicaciones;
  t    record;
begin
  select * into p from public.publicaciones where id = p_id for update;
  if not found or p.tipo <> 'peticion' or p.para is distinct from p_jugador
     or public.campana_de_canal(p.canal_id) <> camp then
    raise exception 'Esa tirada no es tuya';
  end if;
  if p.tirada is not null then
    raise exception 'Ya la has tirado';
  end if;
  select * into t from public.hacer_tirada(p_jugador, p.que, p.modo, p.extra);
  update public.publicaciones set
    habilidad = t.nombre, dado = t.dado, bono = t.bono, dados = t.dados, tirada = t.total, tirada_at = now(),
    resolucion_a_discord = not p.privado and exists (select 1 from public.canales_discord where canal_id = p.canal_id)
  where id = p_id;

  -- Sin más tiradas pendientes, la original vuelve al máster.
  if not exists (select 1 from public.publicaciones
                 where responde_a = p.responde_a and tipo = 'peticion' and tirada is null and id <> p_id) then
    update public.publicaciones set estado = 'pendiente' where id = p.responde_a and estado = 'espera';
  end if;

  -- Con ficha secreta (Roleros), sin el bonificador ni el total si no lo tiene revelado (oculta).
  return jsonb_build_object(
    'habilidad', t.nombre, 'modo', p.modo, 'dado', t.dado, 'extra', p.extra, 'dados', to_jsonb(t.dados),
    'bono', case when public.ve_tirada(p_jugador, p_jugador, p.que) then t.bono end,
    'total', case when public.ve_tirada(p_jugador, p_jugador, p.que) then t.total end,
    'oculta', not public.ve_tirada(p_jugador, p_jugador, p.que),
    'cd', case when p.cd_visible then p.cd end   -- la oculta sigue oculta
  );
end;
$$;
revoke execute on function public.tirar_peticion(text, bigint) from public;
grant execute on function public.tirar_peticion(text, bigint) to anon, authenticated;
