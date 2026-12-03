import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import "@fortawesome/fontawesome-free/css/fontawesome.min.css";
import "@fortawesome/fontawesome-free/css/solid.min.css";
import "../components/codex/codex.css";
import { Lector } from "../components/codex/Lector";
import { codexJugador } from "../lib/codex";

/* Un documento del Codex HDA que el jugador puede leer (lo lleva en el petate,
   se lo ha dado el máster o lo ve en Foundry). Lo comprueba get_codex. */
export function CodexJugador() {
  const { jugadorId, docId } = useParams({ from: "/j/$jugadorId/codex/$docId" });
  const navigate = useNavigate();
  const doc = useQuery({ queryKey: ["codex-doc", jugadorId, docId], queryFn: () => codexJugador(jugadorId, docId) });
  const volver = () => navigate({ to: "/j/$jugadorId/equipo", params: { jugadorId } });
  if (!doc.data) {
    return (
      <div className="codex-lector">
        <header className="codex-barra"><button type="button" className="codex-boton" onClick={volver}><i className="fas fa-arrow-left" /> Equipo</button></header>
        <p className="codex-nota" style={{ padding: 16 }}>{doc.error?.message ?? "Cargando…"}</p>
      </div>
    );
  }
  return <Lector doc={doc.data} onCerrar={volver} cerrarTexto="Equipo" />;
}
