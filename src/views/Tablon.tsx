import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { apuntarseMision, tablero, type Mision } from "../lib/api";
import { ESTADOS_MISION } from "../lib/cronica";
import { nubeConfigurada } from "../lib/supabase";
import { ESCENAS } from "../lib/escenas";
import { CabeceraEscena } from "../components/Escena";

/* El tablón de la Hermandad: los encargos que el máster ha clavado. Cada uno
   se apunta (o se borra) mientras la misión siga abierta. */

export function TarjetaMision({ m, pie }: { m: Mision; pie?: React.ReactNode }) {
  return (
    <article className={`pagina mision mision-${m.estado}`}>
      <div className="pub-cabeza">
        <h2 className="mision-titulo">{m.titulo}</h2>
        <span className={`sello ${m.estado === "abierta" ? "resuelta" : m.estado === "fallida" ? "rechazada" : "pendiente"}`}>{ESTADOS_MISION[m.estado]}</span>
      </div>
      {(m.nivel || m.recompensa) && (
        <dl className="renglones">
          {m.nivel && <div><dt>Nivel</dt><dd>{m.nivel}</dd></div>}
          {m.recompensa && <div><dt>Recompensa</dt><dd>{m.recompensa}</dd></div>}
        </dl>
      )}
      {m.descripcion && <p className="mision-texto">{m.descripcion}</p>}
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
    <CabeceraEscena e={ESCENAS.sala} foco="10% 35%">
      <span className="escena-titulo">Tablón de encargos</span>
      <span className="escena-texto">Lo que la Hermandad ha clavado en la pared de la sala común.</span>
    </CabeceraEscena>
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
