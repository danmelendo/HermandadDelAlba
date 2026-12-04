import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import "@fortawesome/fontawesome-free/css/fontawesome.min.css";
import "@fortawesome/fontawesome-free/css/solid.min.css";
import "../components/codex/codex.css";
import { Lector } from "../components/codex/Lector";
import { codexJugador, unirseLectura, verLectura } from "../lib/codex";

function Espera({ texto, volver }: { texto: string; volver: () => void }) {
  return (
    <div className="codex-lector">
      <header className="codex-barra"><button type="button" className="codex-boton" onClick={volver}><i className="fas fa-arrow-left" /> Equipo</button></header>
      <p className="codex-nota" style={{ padding: 16 }}>{texto}</p>
    </div>
  );
}

/* Un documento del Codex HDA que el jugador puede leer (lo lleva en el petate,
   se lo ha marcado el máster o tiene permiso en Foundry). Lo comprueba get_codex. Desde
   aquí puede invitar a otros a leerlo con él. */
export function CodexJugador() {
  const { jugadorId, docId } = useParams({ from: "/j/$jugadorId/codex/$docId" });
  const navigate = useNavigate();
  const doc = useQuery({ queryKey: ["codex-doc", jugadorId, docId], queryFn: () => codexJugador(jugadorId, docId) });
  const volver = () => navigate({ to: "/j/$jugadorId/equipo", params: { jugadorId } });
  if (!doc.data) return <Espera texto={doc.error?.message ?? "Cargando…"} volver={volver} />;
  return <Lector doc={doc.data} onCerrar={volver} cerrarTexto="Equipo" compartir={{ jugadorId }} />;
}

/* Lectura compartida, el invitado: se une, sigue las páginas de quien la abrió
   (cada 1,5 s) y la deja al salir. Si se acaba, se dice. */
export function LecturaJugador() {
  const { jugadorId, lecturaId } = useParams({ from: "/j/$jugadorId/lectura/$lecturaId" });
  const navigate = useNavigate();
  const volver = () => navigate({ to: "/j/$jugadorId/equipo", params: { jugadorId } });
  useEffect(() => {
    unirseLectura(jugadorId, lecturaId, true).catch(() => {});
    return () => { unirseLectura(jugadorId, lecturaId, false).catch(() => {}); };
  }, [jugadorId, lecturaId]);
  const lectura = useQuery({ queryKey: ["lectura-sigo", lecturaId], queryFn: () => verLectura(jugadorId, lecturaId), refetchInterval: 1500 });
  const viva = lectura.data?.viva === true;
  const doc = useQuery({
    queryKey: ["codex-doc", jugadorId, lectura.data?.documento_id],
    queryFn: () => codexJugador(jugadorId, lectura.data!.documento_id),
    enabled: viva,
    staleTime: Infinity,
  });
  if (lectura.error) return <Espera texto={lectura.error.message} volver={volver} />;
  if (!lectura.data) return <Espera texto="Cargando…" volver={volver} />;
  if (!viva) return <Espera texto={`La lectura de «${lectura.data.titulo}» ha terminado.`} volver={volver} />;
  if (!doc.data) return <Espera texto={doc.error?.message ?? "Cargando…"} volver={volver} />;
  return (
    <Lector
      doc={doc.data}
      onCerrar={volver}
      cerrarTexto="Salir"
      seguir={{ indice: lectura.data.indice, pliego: lectura.data.pliego, anfitrion: lectura.data.anfitrion }}
    />
  );
}
