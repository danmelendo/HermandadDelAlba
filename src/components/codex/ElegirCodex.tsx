import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { catalogoCodex, categoria, type FilaCodex } from "../../lib/codex";

/** Dar un documento del Codex HDA como objeto (al petate o en una recompensa). Solo el máster:
    en Foundry se crea vinculado a su diario y el jugador lo puede leer en la app. */
export function ElegirCodex({ onElegir, texto = "Dar" }: { onElegir: (d: FilaCodex) => void; texto?: string }) {
  const cat = useQuery({ queryKey: ["codex-master"], queryFn: catalogoCodex });
  const [id, setId] = useState("");
  const docs = cat.data?.docs ?? [];
  if (!docs.length) return null;
  const elegido = docs.find((d) => d.id === id);
  return (
    <details className="traspasos">
      <summary className="etiqueta">📜 Un documento del Codex (carta, libro, mapa…)</summary>
      <div className="item-cabeza">
        <select className="campo" aria-label="Documento del Codex" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">— elige —</option>
          {docs.map((d) => <option key={d.id} value={d.id}>{d.titulo} · {categoria(d.categoria).uno}{d.carpeta.length ? ` · ${d.carpeta.join(" › ")}` : ""}</option>)}
        </select>
        <button type="button" className="boton chico secundario" disabled={!elegido} onClick={() => { if (elegido) { onElegir(elegido); setId(""); } }}>{texto}</button>
      </div>
    </details>
  );
}
