import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { miPetate, type FichaDatos } from "../lib/api";
import { esIOS } from "../lib/instalar";

/* El jugador se lleva su ficha (y su petate) a Foundry: un actor de pf1 que
   carga con «Importar datos». La conversión (lib/foundry/exportar.ts, con los
   datos de reglas) se descarga al pulsar. */

export function ExportarFoundry({ jugadorId, f }: { jugadorId: string; f: FichaDatos }) {
  const qc = useQueryClient();
  const [hecho, setHecho] = useState<{ archivo: string; avisos: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const descargar = async () => {
    setOcupado(true);
    setError(null);
    setHecho(null);
    try {
      const [petate, { exportarPf1 }] = await Promise.all([
        qc.fetchQuery({ queryKey: ["petate", jugadorId], queryFn: () => miPetate(jugadorId) }),
        import("../lib/foundry/exportar"),
      ]);
      const x = exportarPf1(f, petate);
      const fichero = new File([JSON.stringify(x.actor, null, 2)], x.archivo, { type: "application/json" });
      // En el iPhone, la app instalada no descarga bien: se comparte (Guardar en Archivos).
      if (esIOS && navigator.canShare?.({ files: [fichero] })) {
        await navigator.share({ files: [fichero] });
      } else {
        const url = URL.createObjectURL(fichero);
        const a = document.createElement("a");
        a.href = url;
        a.download = fichero.name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      setHecho({ archivo: fichero.name, avisos: x.avisos });
    } catch (e) {
      // Cerrar la hoja de compartir no es un error.
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <details className="pagina plegable">
      <summary>
        <h2>Llevar la ficha a Foundry</h2>
      </summary>
      <ol className="pasos">
        <li>
          Descarga tu personaje como actor de Foundry (pf1), con el petate:{" "}
          <button type="button" className="boton chico" disabled={ocupado} onClick={descargar}>
            {ocupado ? "Preparando…" : "Descargar el JSON"}
          </button>
        </li>
        <li>En Foundry, crea un personaje nuevo y, en la lista de actores, clic derecho sobre él → <b>Importar datos</b> (<i>Import Data</i>). Elige el fichero.</li>
      </ol>
      {error && <p className="error">{error}</p>}
      {hecho && (
        <div className="vista-previa">
          <p className="ok">Listo: «{hecho.archivo}».</p>
          {hecho.avisos.map((a) => <p key={a} className="nota">{a}</p>)}
        </div>
      )}
      <p className="nota">
        Importar datos sustituye todo lo que tenga ese actor: mejor sobre uno nuevo. Van los atributos, los PG, los rangos, las
        clases con sus niveles, la raza, los rasgos, las dotes, los conjuros, el trasfondo, las monedas y los objetos; la CA, el
        ataque y las salvaciones los calcula Foundry. Los bonificadores de rasgos y objetos mágicos van como texto, en las notas
        del actor.
      </p>
    </details>
  );
}
