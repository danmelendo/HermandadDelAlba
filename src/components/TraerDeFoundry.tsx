import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { actorTraido, conexionesFoundry, listaFoundry, pedirActorFoundry, type ActorDeLista } from "../lib/api";
import { CAMPANA } from "../lib/campana";
import type { FuentePf1 } from "../lib/foundry/pf1";
import { haceCuanto } from "../lib/formato";

/* «Traer la ficha de Foundry» desde el despacho, sin descargar el JSON. La app
   no puede hablar con Foundry: el módulo (1.9.0) sube la lista de personajes y
   PNJ, el máster elige uno (pedir_actor_foundry) y el módulo, que lo mira cada
   5 s, contesta con el actor; aquí se le da a ImportarFoundry, que lo convierte
   y lo enseña como si viniera del fichero. */

const MAX = 40;
const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** El módulo mira las peticiones cada 5 s (y antes de la 1.9.0, la cola cada 30): con más de 90 s sin señales, está cerrado. */
const abierto = (usada: string | null) => !!usada && Date.now() - Date.parse(usada) < 90_000;

export function TraerDeFoundry({ onActor }: { onActor: (actor: FuentePf1, nombre: string) => void }) {
  const [busca, setBusca] = useState("");
  const [pedido, setPedido] = useState<{ id: number; nombre: string; desde: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ahora, setAhora] = useState(Date.now());

  const lista = useQuery({ queryKey: ["foundry-lista"], queryFn: () => listaFoundry(CAMPANA), refetchInterval: 60_000 });
  const conexiones = useQuery({ queryKey: ["foundry-conexiones"], queryFn: () => conexionesFoundry(CAMPANA), refetchInterval: 15_000 });
  const traido = useQuery({
    queryKey: ["foundry-traido", pedido?.id],
    queryFn: () => actorTraido(pedido!.id),
    enabled: !!pedido,
    refetchInterval: (q) => (q.state.data?.hecha_at ? false : 2000),
    gcTime: 0,
  });

  const pedir = useMutation({
    mutationFn: (a: ActorDeLista) => pedirActorFoundry(a.conexion_id, a.actor_id),
    onMutate: () => setError(null),
    onSuccess: (id, a) => setPedido({ id, nombre: a.nombre, desde: Date.now() }),
  });

  // Mientras espera, el reloj (para avisar si Foundry tarda).
  useEffect(() => {
    if (!pedido) return;
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pedido]);

  // La respuesta del módulo.
  const r = traido.data;
  useEffect(() => {
    if (!pedido || !r?.hecha_at) return;
    setPedido(null);
    if (r.actor) onActor(r.actor, pedido.nombre);
    else setError(r.error ?? "Foundry no ha mandado nada.");
  }, [r, pedido, onActor]);

  const varios = (conexiones.data?.length ?? 0) > 1;
  const nombreDe = useMemo(() => new Map((conexiones.data ?? []).map((c) => [c.id, c.nombre])), [conexiones.data]);
  const encontrados = useMemo(() => {
    const q = sinTildes(busca.trim());
    if (q.length < 2) return [];
    return (lista.data ?? []).filter((a) => sinTildes(`${a.nombre} ${a.carpeta ?? ""}`).includes(q));
  }, [busca, lista.data]);

  const cerrados = (conexiones.data ?? []).filter((c) => !abierto(c.usada_at));
  const espera = pedido ? Math.round((ahora - pedido.desde) / 1000) : 0;

  return (
    <div className="traer-foundry">
      <h3 className="subtitulo">Desde Foundry, sin descargar nada</h3>
      {conexiones.data?.length === 0 && <p className="nota">No hay ningún Foundry conectado: se conecta en Canales, Discord y Foundry.</p>}
      {cerrados.map((c) => (
        <p key={c.id} className="nota">
          {varios ? `«${c.nombre}»` : "Foundry"} está cerrado{c.usada_at ? ` (última señal ${haceCuanto(c.usada_at)})` : ""}: para traer un actor, ábrelo con el máster dentro.
        </p>
      ))}
      {lista.isSuccess && lista.data.length === 0 && (conexiones.data?.length ?? 0) > 0 && (
        <p className="nota">Todavía no ha llegado la lista de actores: hace falta el módulo hermandad-sync 1.9.0 (o más) en Foundry y abrir el mundo como máster.</p>
      )}
      {(lista.data?.length ?? 0) > 0 && (
        <>
          <input className="campo" type="search" placeholder={`Buscar entre ${lista.data!.length} personajes y PNJ (nombre o carpeta)…`}
            value={busca} onChange={(e) => setBusca(e.target.value)} disabled={!!pedido} />
          {encontrados.length > 0 && (
            <ul className="actores-foundry">
              {encontrados.slice(0, MAX).map((a) => (
                <li key={`${a.conexion_id}-${a.actor_id}`}>
                  <button type="button" className="actor-foundry" disabled={!!pedido || pedir.isPending} onClick={() => pedir.mutate(a)}>
                    <b>{a.nombre}</b>
                    <small>
                      {a.tipo === "npc" ? "PNJ" : a.de_jugador ? "Personaje de jugador" : "Personaje"}
                      {a.carpeta && ` · ${a.carpeta}`}
                      {varios && ` · ${nombreDe.get(a.conexion_id) ?? "Foundry"}`}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {encontrados.length > MAX && <p className="nota">Y {encontrados.length - MAX} más: afina la búsqueda.</p>}
          {busca.trim().length >= 2 && encontrados.length === 0 && <p className="nota">Ninguno se llama así.</p>}
        </>
      )}
      {pedido && (
        <div className="esperando-foundry">
          <p>Pidiendo «{pedido.nombre}» a Foundry…</p>
          {espera >= 15 && <p className="nota">Foundry aún no contesta: tiene que estar abierto con el máster dentro y el módulo hermandad-sync 1.9.0 (o más). Si lo abres ahora, lo mandará entonces.</p>}
          <button type="button" className="boton secundario" onClick={() => setPedido(null)}>Dejarlo</button>
        </div>
      )}
      {(error || pedir.error || lista.error) && <p className="error">{error ?? pedir.error?.message ?? lista.error?.message}</p>}
    </div>
  );
}
