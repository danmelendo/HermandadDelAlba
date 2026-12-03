import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { hilo, llamarMaster, responderHilo } from "../lib/api";
import { TIPOS_PUB, defTipo, type TipoPub } from "../lib/cronica";
import { escena } from "../lib/escenas";
import { usePedirFondo } from "../lib/fondo";
import { usePedirMusica } from "../lib/musica";
import { nubeConfigurada } from "../lib/supabase";
import { TarjetaPublicacion } from "../components/Publicacion";
import { BotonTirar, useCanales } from "./Cronica";
import { marcarCronicaVista } from "./Jugador";
import { marcarHiloVisto } from "../lib/vistos";

/* Un hilo, entero y en orden: la publicación que lo abre y todo lo que ha
   pasado después (tiradas pedidas, respuestas del máster y de los jugadores).
   Quien participa puede responder aquí y tirar lo que le toca. */

// En un hilo se responde: con quién va lo fija quien lo abre.
const TIPOS_RESPUESTA = TIPOS_PUB.filter((t) => !t.soloMaster);

function Responder({ jugadorId, raiz, alResponder }: { jugadorId: string; raiz: number; alResponder: () => void }) {
  const [tipo, setTipo] = useState<TipoPub>("charla");
  const [texto, setTexto] = useState("");
  const def = defTipo(tipo)!;
  const enviar = useMutation({
    mutationFn: () => responderHilo(jugadorId, raiz, tipo, texto.trim()),
    onSuccess: () => {
      setTexto("");
      alResponder();
    },
  });
  return (
    <form className="pagina escribir" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) enviar.mutate(); }}>
      <label>
        <span className="etiqueta">Responder en el hilo</span>
        <select className="campo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoPub)}>
          {TIPOS_RESPUESTA.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      </label>
      <textarea className="campo" rows={3} maxLength={4000} placeholder={def.pista} value={texto} onChange={(e) => setTexto(e.target.value)} />
      {def.master === "siempre" && <span className="nota">El máster decide qué pasa: si hace falta tirar, te lo pedirá.</span>}
      <button className="boton" disabled={!texto.trim() || enviar.isPending}>{enviar.isPending ? "Enviando…" : "Responder"}</button>
      {enviar.error && <p className="error">{enviar.error.message}</p>}
    </form>
  );
}

/** En un hilo entre jugadores (libre): llamar al máster cuando hace falta. */
function LlamarMaster({ jugadorId, raiz, alLlamar }: { jugadorId: string; raiz: number; alLlamar: () => unknown }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const llamar = useMutation({ mutationFn: () => llamarMaster(jugadorId, raiz, motivo.trim()), onSuccess: alLlamar });
  if (!abierto) {
    return (
      <div className="llamar-master">
        <span className="tenue-claro">Es entre vosotros: el máster no interviene salvo que le llaméis.</span>
        <button className="boton chico claro" onClick={() => setAbierto(true)}>🔔 Llamar al máster</button>
      </div>
    );
  }
  return (
    <form className="pagina escribir" onSubmit={(e) => { e.preventDefault(); llamar.mutate(); }}>
      <span className="etiqueta">Llamar al máster</span>
      <textarea className="campo" rows={2} maxLength={1000} placeholder="Para qué (opcional): «queremos cerrar el trato», «¿tiramos algo?»…" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <div className="fila">
        <button className="boton" disabled={llamar.isPending}>{llamar.isPending ? "Llamando…" : "🔔 Llamar"}</button>
        <button type="button" className="boton chico secundario" onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
      {llamar.error && <p className="error">{llamar.error.message}</p>}
    </form>
  );
}

export function HiloJugador() {
  const { jugadorId, hiloId } = useParams({ from: "/j/$jugadorId/cronica/$hiloId" });
  const qc = useQueryClient();
  const raiz = Number(hiloId);
  const datos = useQuery({
    queryKey: ["hilo", jugadorId, raiz],
    queryFn: async () => {
      const h = await hilo(jugadorId, raiz);
      marcarCronicaVista(jugadorId);
      // Leído hasta lo último que hay (hora del servidor).
      const ultima = [h.raiz, ...h.respuestas].map((p) => p.created_at).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      if (ultima) marcarHiloVisto(jugadorId, raiz, ultima);
      return h;
    },
    enabled: nubeConfigurada,
    refetchInterval: 8_000, // con el hilo abierto, lo que pida el máster aparece enseguida
    staleTime: 0,
  });
  const { activos } = useCanales();
  const canal = activos.find((c) => c.id === datos.data?.raiz.canal_id);
  usePedirFondo(escena(canal?.escena)?.id);
  usePedirMusica(canal?.musica);

  // Devuelve la promesa: el botón sigue «Tirando…» hasta que el resultado ya está en el hilo.
  const refrescar = () =>
    Promise.all(["hilo", "cronica", "mis-hilos", "mis-tiradas", "avisos"].map((k) => qc.invalidateQueries({ queryKey: [k, jugadorId] })));

  // Lo que te toca tirar en este hilo va abajo, junto a responder, siempre a la vista.
  // Al entrar (o cuando llega una petición nueva) se baja hasta ahí.
  const porTirar = (datos.data?.respuestas ?? []).filter((p) => p.tipo === "peticion" && p.para === jugadorId && p.tirada === null);
  const caja = useRef<HTMLDivElement>(null);
  const vistas = useRef(new Set<number>());
  useEffect(() => {
    const nuevas = porTirar.filter((p) => !vistas.current.has(p.id));
    if (!nuevas.length) return;
    nuevas.forEach((p) => vistas.current.add(p.id));
    caja.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [porTirar.map((p) => p.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const volver = (
    <Link to="/j/$jugadorId/cronica" params={{ jugadorId }} className="boton chico claro volver-canal">
      ← {canal ? `#${canal.nombre}` : "Crónica"}
    </Link>
  );
  if (datos.isLoading) return <>{volver}<p className="tenue-claro">Cargando…</p></>;
  if (datos.error || !datos.data) return <>{volver}<p className="error-claro">{datos.error?.message ?? "Ese hilo no existe"}</p></>;

  const { raiz: r, respuestas } = datos.data;
  const abierto = r.estado === "libre" || r.estado === "pendiente" || r.estado === "espera";
  const gente = r.participantes ?? [];
  return (
    <div className="hilo-pantalla">
      {volver}
      {gente.length > 0 && (
        <p className="tenue-claro">
          {gente.length > 1 ? "👥 Hilo de grupo" : "👤 Hilo individual"}: {gente.map((x) => (x.id === jugadorId ? "tú" : x.nombre)).join(", ")}
          {r.privado && " · privado"}
        </p>
      )}
      <TarjetaPublicacion p={r} enHilo />
      {respuestas.length > 0 && (
        <div className="hilo-respuestas">
          {respuestas.map((p) => (
            <TarjetaPublicacion key={p.id} p={p} enHilo />
          ))}
        </div>
      )}
      {porTirar.length > 0 && (
        <div ref={caja} className="pagina te-toca-tirar">
          <h2>🎲 Te toca tirar</h2>
          {porTirar.map((p) => (
            <div key={p.id} className="te-toca-una">
              {p.texto && p.texto !== "Tira." && <p className="pub-texto">{p.texto}</p>}
              <BotonTirar jugadorId={jugadorId} p={p} alTirar={refrescar} />
            </div>
          ))}
          <p className="nota">La tirada la hace la app con tu ficha. El resultado sale aquí mismo, en el hilo.</p>
        </div>
      )}
      {r.estado === "libre" && gente.length > 1 && gente.some((x) => x.id === jugadorId) && (
        <LlamarMaster jugadorId={jugadorId} raiz={raiz} alLlamar={refrescar} />
      )}
      {abierto ? (
        <Responder jugadorId={jugadorId} raiz={raiz} alResponder={refrescar} />
      ) : (
        <p className="tenue-claro">Este hilo está cerrado. Para seguir, abre uno nuevo en el canal.</p>
      )}
    </div>
  );
}
