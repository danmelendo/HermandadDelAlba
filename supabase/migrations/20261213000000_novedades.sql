-- =============================================================================
-- La Hermandad del Alba · novedades en los hilos de cada jugador
--
--   · mis_hilos da también las charlas (hilos «libres») con movimiento en las
--     dos últimas semanas, no solo lo que espera al máster o a una tirada: si
--     alguien abre una conversación contigo, sale en «Tus hilos abiertos».
--   · Cada hilo trae `novedad_at`: lo último que ha escrito OTRO (un jugador o
--     el máster). El móvil apunta cuándo abrió cada hilo y, si hay algo más
--     nuevo, enciende el punto de la Crónica y marca el hilo como nuevo.
--
-- Va después de 20261212000000_con_quien.sql. Idempotente.
-- =============================================================================

create or replace function public.mis_hilos(p_jugador text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  camp text := public.campana_asincrona(p_jugador);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'canal_id', s.canal_id, 'autor', s.autor, 'texto', left(s.texto, 120), 'estado', s.estado,
      'me_toca', s.me_toca, 'ultima_at', s.ultima_at, 'novedad_at', s.novedad_at
    ) order by s.ultima_at desc)
    from (
      select r.id, r.canal_id, r.autor, r.texto, r.estado,
        exists (select 1 from public.publicaciones h
                where h.responde_a = r.id and h.tipo = 'peticion' and h.para = p_jugador and h.tirada is null) as me_toca,
        greatest(r.created_at, (select max(h.created_at) from public.publicaciones h where h.responde_a = r.id)) as ultima_at,
        (select max(x.created_at) from public.publicaciones x
          where (x.id = r.id or x.responde_a = r.id) and x.jugador_id is distinct from p_jugador
            -- las peticiones a otros (escuchas a escondidas) no son novedad para ti
            and (x.tipo <> 'peticion' or x.para = p_jugador)) as novedad_at
      from public.publicaciones r
      join public.canales c on c.id = r.canal_id and c.campana_id = camp and c.activo
      where r.responde_a is null
        and r.estado in ('libre', 'pendiente', 'espera')
        and p_jugador = any (public.participantes(r.id))
    ) s
    -- Las charlas, solo si hay alguien más (no lo que uno habla o piensa solo).
    where s.estado <> 'libre' or (s.novedad_at is not null and s.ultima_at > now() - interval '14 days')
  ), '[]'::jsonb);
end;
$$;
