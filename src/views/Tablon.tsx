import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { apuntarseMision, tablero, type Mision } from "../lib/api";
import { ESTADOS_MISION } from "../lib/cronica";
import { nubeConfigurada } from "../lib/supabase";


/* El tablón de la Hermandad: los encargos que el máster ha clavado. Cada uno
   se apunta (o se borra) mientras la misión siga abierta. */

export function TarjetaMision({ m, pie }: { m: Mision; pie?: React.ReactNode }) {
  const d = m.detalles ?? {};
  // Lo del encargo, en renglones (los de Foundry traen más: tipo, riesgo, quién lo pide…).
  const renglones = ([
    ["Tipo", d.tipo], ["Riesgo", d.riesgo], ["Nivel", m.nivel], ["Grupo", d.grupo],
    ["Solicitante", d.solicitante], ["Dónde", d.ubicacion], ["Recompensa", m.recompensa],
  ] as [string, string | null | undefined][]).filter((x): x is [string, string] => !!x[1]);
  return (
    <article className={`pagina mision mision-${m.estado}`}>
      <div className="pub-cabeza">
        <h2 className="mision-titulo">{m.titulo}</h2>
        <span className={`sello ${m.estado === "abierta" ? "resuelta" : m.estado === "fallida" ? "rechazada" : "pendiente"}`}>{ESTADOS_MISION[m.estado]}</span>
      </div>
      {renglones.length > 0 && (
        <dl className="renglones">
          {renglones.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      {m.descripcion && <p className="mision-texto">{m.descripcion}</p>}
      {d.observaciones && <p className="mision-texto"><b>Observaciones:</b> {d.observaciones}</p>}
      {d.restricciones && <p className="mision-texto"><b>Restricciones del gremio:</b> {d.restricciones}</p>}
      {(d.codigo || d.fecha || d.oficial) && (
        <p className="tenue mision-pie">{[d.codigo, d.fecha && `publicada: ${d.fecha}`, d.oficial && `oficial: ${d.oficial}`].filter(Boolean).join(" · ")}</p>
      )}
      <p className="nota">
        {m.apuntados.length === 0 ? "Nadie apuntado" : `Van: ${m.apuntados.map((a) => a.nombre).join(", ")}`}
        {m.plazas ? ` · ${m.apuntados.length}/${m.plazas} plazas` : ""}
      </p>
      {pie}
    </article>
  );
}

export function Tablon() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId" });
  const qc = useQueryClient();
  const misiones = useQuery({ queryKey: ["tablero", jugadorId], queryFn: () => tablero(jugadorId), enabled: nubeConfigurada, refetchInterval: 60_000 });
  const apuntar = useMutation({
    mutationFn: ({ id, si }: { id: number; si: boolean }) => apuntarseMision(jugadorId, id, si),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tablero", jugadorId] }),
  });

  const cabecera = (
    <div className="cabecera-canal">
      <span className="cabecera-canal-nombre">Tablón de encargos</span>
      <span className="cabecera-canal-texto">Lo que la Hermandad ha clavado en la pared de la sala común.</span>
    </div>
  );
  if (misiones.isLoading) return <>{cabecera}<p className="tenue-claro">Cargando…</p></>;
  if (misiones.error) return <>{cabecera}<p className="error-claro">{misiones.error.message}</p></>;
  if (!misiones.data?.length) return <>{cabecera}<p className="tenue-claro">El tablón está vacío. Vuelve más tarde.</p></>;

  return (
    <>
      {cabecera}
      {misiones.data.map((m) => {
        const voy = m.apuntados.some((a) => a.id === jugadorId);
        const llena = !!m.plazas && m.apuntados.length >= m.plazas;
        return (
          <TarjetaMision
            key={m.id}
            m={m}
            pie={
              m.estado === "abierta" && (
                <button
                  className={`boton chico ${voy ? "secundario" : ""}`}
                  disabled={apuntar.isPending || (!voy && llena)}
                  onClick={() => apuntar.mutate({ id: m.id, si: !voy })}
                >
                  {voy ? "Borrarme" : llena ? "Sin plazas" : "Apuntarme"}
                </button>
              )
            }
          />
        );
      })}
      {apuntar.error && <p className="error-claro">{apuntar.error.message}</p>}
    </>
  );
}
