import { useCallback, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { importarFoundry, importarFoundryMaster } from "../lib/api";
import { convertirPf1, leerExportacion, type Conversion, type FuentePf1 } from "../lib/foundry/pf1";
import { esObjeto, ordenados } from "../lib/ficha";
import { oro } from "../lib/formato";
import { TraerDeFoundry } from "./TraerDeFoundry";

/* El jugador sube el JSON que exporta Foundry (pf1). La conversión se hace en
   el navegador; el servidor (importar_foundry) solo la guarda. Si su personaje
   ya está atado al módulo de Foundry, el servidor lo rechaza: manda el módulo.
   Con `master`, lo mismo desde el despacho, a cualquier ficha de la campaña
   (importar_foundry_master): no la marca como asignada, y `onImportado` deja
   que el editor recargue lo guardado. El máster, además, puede pedir el actor
   directamente al módulo de Foundry (TraerDeFoundry), sin el fichero. */

export function ImportarFoundry({ jugadorId, abierto = false, master = false, onImportado, puede }: {
  jugadorId: string;
  abierto?: boolean;
  master?: boolean;
  onImportado?: () => Promise<void> | void;
  /** Antes de guardar (el editor pregunta si hay cambios sin guardar, que se perderían). */
  puede?: () => boolean;
}) {
  const qc = useQueryClient();
  const [conv, setConv] = useState<Conversion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [petate, setPetate] = useState(true);
  const [hecho, setHecho] = useState(false);

  const guardar = useMutation({
    mutationFn: () => (master ? importarFoundryMaster : importarFoundry)(jugadorId, conv!.ficha, petate ? conv!.oro : null, petate ? conv!.objetos : null),
    onSuccess: async () => {
      setHecho(true);
      setConv(null);
      ["ficha", "petate", "inventario"].forEach((k) => qc.invalidateQueries({ queryKey: [k, jugadorId] }));
      if (master) {
        qc.invalidateQueries({ queryKey: ["jugadores"] });
        qc.invalidateQueries({ queryKey: ["resumen-master"] });
      }
      await onImportado?.();
    },
  });

  /** Del fichero o del módulo: se convierte aquí y se enseña antes de guardar. */
  const convertir = useCallback((dame: () => FuentePf1 | Promise<FuentePf1>) => {
    setError(null);
    setHecho(false);
    setConv(null);
    guardar.reset();
    Promise.resolve()
      .then(dame)
      .then((fuente) => setConv(convertirPf1(fuente)))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [guardar.reset]);

  const leer = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20_000_000) return setError("El fichero es demasiado grande.");
    convertir(async () => leerExportacion(await f.text()));
  };
  const delModulo = useCallback((actor: FuentePf1) => convertir(() => actor), [convertir]);

  const f = conv?.ficha;
  const pg = esObjeto(f?.pg) ? f.pg : {};
  const cuantos = (k: string) => ordenados(f?.[k]).length;

  return (
    <details className="pagina plegable" open={abierto}>
      <summary>
        <h2>Traer la ficha de Foundry</h2>
      </summary>
      {master && <TraerDeFoundry onActor={delModulo} />}
      {master && <h3 className="subtitulo">O con el fichero</h3>}
      <ol className="pasos">
        <li>En Foundry, en la lista de actores, clic derecho sobre {master ? "el" : "tu"} personaje → <b>Exportar datos</b> (<i>Export Data</i>).</li>
        <li>Se descarga un fichero <code>.json</code>. Elígelo aquí:</li>
      </ol>
      <input className="campo" type="file" accept=".json,application/json" onChange={(e) => {
        leer(e.target.files?.[0]);
        e.target.value = ""; // para poder volver a elegir el mismo fichero
      }} />
      {error && <p className="error">{error}</p>}

      {conv && f && (
        <div className="vista-previa">
          <p>
            <b>{conv.nombre || "Sin nombre"}</b>
            {" · "}{String(f.raza || "¿raza?")} · {String(f.clase || "¿clase?")}
          </p>
          <p className="nota">
            PG {String(pg.actual ?? "?")}/{String(pg.max ?? "?")} · {cuantos("dotes")} dotes · {cuantos("rasgos")} rasgos · {cuantos("conjuros")} conjuros
            {conv.oro !== null && <> · {oro(conv.oro)}</>} · {conv.objetos.length} objetos
          </p>
          {conv.avisos.map((a) => <p key={a} className="error">{a}</p>)}
          <label className="casilla-linea">
            <input type="checkbox" checked={petate} onChange={(e) => setPetate(e.target.checked)} />
            Cambiar también el oro y los objetos del equipo por los de Foundry
          </label>
          <button className="boton" disabled={guardar.isPending} onClick={() => (!puede || puede()) && guardar.mutate()}>
            {guardar.isPending ? "Guardando…" : master ? "Guardar en esta ficha" : "Guardar en mi ficha"}
          </button>
        </div>
      )}
      {guardar.error && <p className="error">{guardar.error.message}</p>}
      {hecho && <p className="ok">Ficha actualizada.</p>}
      <p className="nota">
        Lo que no viene de Foundry (lo que {master ? "se haya" : "hayas"} añadido aquí) se conserva.
        {master && " No la marca como asignada: eso lo decides tú."}
      </p>
    </details>
  );
}
