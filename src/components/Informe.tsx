import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { entregarInforme, imagenInformeJugador, imagenInformeMaster, revisarInforme, subirImagenInforme, type EstadoInforme, type InformeMision, type InformeMisionMaster } from "../lib/api";
import { haceCuanto, oro } from "../lib/formato";
import { CampoTexto, TextoDiscord } from "./TextoDiscord";
import { BotonImagen, TextoConImagenes } from "./Trasfondo";

/* Los informes de misión: el grupo entrega un encargo del tablón con un
   informe (formato de Discord) y el máster lo aprueba o lo devuelve con una
   nota. Uno por encargo; lo escribe o lo corrige cualquiera de los que fueron.
   Lleva imágenes como el trasfondo (una línea `![pie](imagen:12)`, con el 🖼). */

const ESPACIO = "imagen-informe";

export const SELLO_INFORME: Record<EstadoInforme, string> = {
  pendiente: "📜 Informe entregado",
  devuelto: "↩️ Informe devuelto",
  aprobado: "✅ Encargo cumplido",
};
const ESTADO_INFORME: Record<EstadoInforme, string> = { pendiente: "Espera al máster", devuelto: "Devuelto", aprobado: "Aprobado" };

const veces = (n: number) => (n === 1 ? "una vez" : `${n} veces`);

/** El borrador se guarda en el móvil: un informe largo no se pierde si la app se cierra. */
const claveBorrador = (jugadorId: string, misionId: number) => `hermandad:informe:${jugadorId}:${misionId}`;

export function EditorInforme({ jugadorId, misionId, titulo, inicial, alTerminar }: {
  jugadorId: string; misionId: number; titulo: string; inicial?: string; alTerminar: () => void;
}) {
  const qc = useQueryClient();
  const clave = claveBorrador(jugadorId, misionId);
  const [texto, setTexto] = useState(() => localStorage.getItem(clave) ?? inicial ?? "");
  useEffect(() => {
    if (texto && texto !== inicial) localStorage.setItem(clave, texto);
    else localStorage.removeItem(clave);
  }, [clave, texto, inicial]);
  const entregar = useMutation({
    mutationFn: () => entregarInforme(jugadorId, misionId, texto.trim()),
    onSuccess: () => {
      localStorage.removeItem(clave);
      qc.invalidateQueries({ queryKey: ["mis-informes", jugadorId] });
      qc.invalidateQueries({ queryKey: ["tablero", jugadorId] });
      alTerminar();
    },
  });
  return (
    <form className="informe-editor" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) entregar.mutate(); }}>
      {!inicial && <p className="nota">El informe del grupo para «{titulo}». Lo lee el máster; si le falta algo, os lo devuelve para completarlo.</p>}
      <CampoTexto
        valor={texto}
        cambiar={setTexto}
        rows={8}
        maxLength={8000}
        etiqueta={`Informe de «${titulo}»`}
        placeholder="Qué os encargaron, qué pasó, qué encontrasteis y cómo acabó…"
        extra={(meter) => <BotonImagen subir={(im) => subirImagenInforme(jugadorId, misionId, im)} meter={meter} />}
        vista={(t) => <TextoConImagenes texto={t} cargar={(id) => imagenInformeJugador(jugadorId, id)} espacio={ESPACIO} />}
      />
      <div className="fila-botones">
        <button className="boton chico" disabled={!texto.trim() || entregar.isPending}>{entregar.isPending ? "Entregando…" : "Entregar al máster"}</button>
        <button type="button" className="boton chico secundario" onClick={alTerminar}>Cancelar</button>
      </div>
      {entregar.error && <p className="error">{entregar.error.message}</p>}
    </form>
  );
}

function Cabeza({ inf }: { inf: InformeMision }) {
  return (
    <div className="informe-cabeza">
      <h2>{inf.titulo}</h2>
      <span className="informe-sello">{ESTADO_INFORME[inf.estado]}</span>
    </div>
  );
}

const entregado = (inf: InformeMision) => `${inf.devoluciones ? "Corregido" : "Entregado"}${inf.autor ? ` por ${inf.autor}` : ""} ${haceCuanto(inf.entregado_at)}`;

/** Lo que dijo el máster al revisarlo. */
function Veredicto({ inf }: { inf: InformeMision }) {
  if (inf.estado === "pendiente" || !inf.revisado_at) return null;
  return (
    <div className="informe-nota">
      <p className="informe-nota-quien">
        {inf.estado === "aprobado" ? `Aprobado ${haceCuanto(inf.revisado_at)}` : `El máster lo devuelve ${haceCuanto(inf.revisado_at)}`}
        {inf.oro ? ` · ${oro(inf.oro)} para cada uno` : ""}
      </p>
      {inf.nota && <TextoDiscord texto={inf.nota} />}
    </div>
  );
}

/** El informe, para quien fue al encargo: leerlo, retocarlo mientras espera o corregirlo si vuelve. */
export function InformeJugador({ inf, jugadorId }: { inf: InformeMision; jugadorId: string }) {
  const [editando, setEditando] = useState(false);
  const cuerpo = editando ? (
    <EditorInforme jugadorId={jugadorId} misionId={inf.mision_id} titulo={inf.titulo} inicial={inf.texto} alTerminar={() => setEditando(false)} />
  ) : (
    <>
      <TextoConImagenes texto={inf.texto} cargar={(id) => imagenInformeJugador(jugadorId, id)} espacio={ESPACIO} />
      {inf.estado !== "aprobado" && (
        <div className="fila-botones">
          <button className="boton chico secundario" onClick={() => setEditando(true)}>
            {inf.estado === "devuelto" ? "Corregir y volver a entregar" : "Retocar"}
          </button>
        </div>
      )}
    </>
  );
  return (
    <article id={`informe-${inf.mision_id}`} className={`pagina informe informe-${inf.estado}`}>
      <Cabeza inf={inf} />
      <p className="tenue informe-meta">{entregado(inf)}</p>
      {inf.estado === "devuelto" && <Veredicto inf={inf} />}
      {inf.estado === "aprobado" ? (
        <>
          <Veredicto inf={inf} />
          <details className="informe-plegado">
            <summary>Leer el informe</summary>
            {cuerpo}
          </details>
        </>
      ) : cuerpo}
    </article>
  );
}

/* ----------------------------------------------------------- el máster -- */

function Revisar({ inf }: { inf: InformeMisionMaster }) {
  const qc = useQueryClient();
  const [nota, setNota] = useState("");
  const [cuanto, setCuanto] = useState("");
  const n = inf.apuntados.length;
  const oroCada = Number(cuanto.replace(",", ".")) || 0;
  const revisar = useMutation({
    mutationFn: (aprobar: boolean) => revisarInforme(inf.id, aprobar, nota.trim(), aprobar && oroCada > 0 ? oroCada : null),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["informes-mision-master"] });
      qc.invalidateQueries({ queryKey: ["misiones-master"] });
      qc.invalidateQueries({ queryKey: ["jugadores"] });
    },
  });
  return (
    <div className="informe-revisar">
      <textarea className="campo" rows={2} maxLength={2000} placeholder="Nota para el grupo (para devolverlo, di qué le falta)" value={nota} onChange={(e) => setNota(e.target.value)} />
      <label className="informe-oro">
        <span className="etiqueta">Oro para cada uno al aprobar</span>
        <span className="fila">
          <input className="campo cifra" inputMode="decimal" placeholder="0" value={cuanto} onChange={(e) => setCuanto(e.target.value.replace(/[^0-9.,]/g, ""))} />
          <span className="tenue">po × {n} {n === 1 ? "personaje" : "personajes"}{oroCada > 0 && n > 1 ? ` = ${oro(oroCada * n)}` : ""}</span>
        </span>
        {inf.recompensa && <span className="tenue">En el cartel: {inf.recompensa}</span>}
      </label>
      <div className="fila-botones">
        <button
          className="boton chico"
          disabled={revisar.isPending}
          onClick={() => (oroCada <= 0 || confirm(`¿Aprobar y dar ${oro(oroCada)} a cada uno (${inf.apuntados.map((a) => a.nombre).join(", ")})?`)) && revisar.mutate(true)}
        >
          ✅ Aprobar
        </button>
        <button className="boton chico secundario" disabled={revisar.isPending || !nota.trim()} title={nota.trim() ? undefined : "Escribe en la nota qué le falta"} onClick={() => revisar.mutate(false)}>
          ↩️ Devolver
        </button>
      </div>
      {revisar.error && <p className="error">{revisar.error.message}</p>}
    </div>
  );
}

export function InformeMaster({ inf }: { inf: InformeMisionMaster }) {
  const cuerpo = <TextoConImagenes texto={inf.texto} cargar={imagenInformeMaster} espacio={ESPACIO} />;
  return (
    <article className={`pagina informe informe-${inf.estado}`}>
      <Cabeza inf={inf} />
      <p className="tenue informe-meta">
        {entregado(inf)} · Fueron: {inf.apuntados.map((a) => a.nombre).join(", ") || "nadie"}
      </p>
      {inf.estado === "pendiente" && inf.devoluciones > 0 && inf.nota && (
        <div className="informe-nota">
          <p className="informe-nota-quien">Lo devolviste {veces(inf.devoluciones)}; tu última nota:</p>
          <TextoDiscord texto={inf.nota} />
        </div>
      )}
      {inf.estado === "aprobado" ? (
        <>
          <Veredicto inf={inf} />
          {inf.foundry && inf.visible && (
            <p className="nota">Sigue clavado: márcalo como Completada en el tablón de Foundry para descolgarlo.</p>
          )}
          <details className="informe-plegado">
            <summary>Leer el informe</summary>
            {cuerpo}
          </details>
        </>
      ) : (
        <>
          {inf.estado === "devuelto" && <Veredicto inf={inf} />}
          {cuerpo}
          {inf.estado === "pendiente" && <Revisar inf={inf} />}
          {inf.estado === "devuelto" && <p className="tenue">Esperando a que lo corrijan.</p>}
        </>
      )}
    </article>
  );
}
