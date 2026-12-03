import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { hilo, responderHilo } from "../lib/api";
import { TIPOS_PUB, defTipo, type TipoPub } from "../lib/cronica";
import { escena } from "../lib/escenas";
import { usePedirFondo } from "../lib/fondo";
import { usePedirMusica } from "../lib/musica";
import { nubeConfigurada } from "../lib/supabase";
import { TarjetaPublicacion } from "../components/Publicacion";
import { BotonTirar, useCanales } from "./Cronica";
import { marcarCronicaVista } from "./Jugador";

/* Un hilo, entero y en orden: la publicación que lo abre y todo lo que ha
   pasado después (tiradas pedidas, respuestas del máster y de los jugadores).
   Quien participa puede responder aquí y tirar lo que le toca. */

// En un hilo no se abre otro trato con alguien: eso es un hilo nuevo.
const TIPOS_RESPUESTA = TIPOS_PUB.filter((t) => !t.soloMaster && !t.conQuien);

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

export function HiloJugador() {
  const { jugadorId, hiloId } = useParams({ from: "/j/$jugadorId/cronica/$hiloId" });
  const qc = useQueryClient();
  const raiz = Number(hiloId);
  const datos = useQuery({
    queryKey: ["hilo", jugadorId, raiz],
    queryFn: async () => {
      const h = await hilo(jugadorId, raiz);
      marcarCronicaVista(jugadorId);
      return h;
    },
    enabled: nubeConfigurada,
    refetchInterval: 20_000,
    staleTime: 0,
  });
  const { activos } = useCanales();
  const canal = activos.find((c) => c.id === datos.data?.raiz.canal_id);
  usePedirFondo(escena(canal?.escena)?.id);
  usePedirMusica(canal?.musica);

  const refrescar = () => {
    ["hilo", "cronica", "mis-hilos", "mis-tiradas", "avisos"].forEach((k) => qc.invalidateQueries({ queryKey: [k, jugadorId] }));
  };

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
            <TarjetaPublicacion
              key={p.id}
              p={p}
              enHilo
              pie={p.tipo === "peticion" && p.para === jugadorId && p.tirada === null && <BotonTirar jugadorId={jugadorId} p={p} alTirar={refrescar} />}
            />
          ))}
        </div>
      )}
      {abierto ? (
        <Responder jugadorId={jugadorId} raiz={raiz} alResponder={refrescar} />
      ) : (
        <p className="tenue-claro">Este hilo está cerrado. Para seguir, abre uno nuevo en el canal.</p>
      )}
    </div>
  );
}
