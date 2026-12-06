import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { apuntarseMision, misInformes, tablero, type Mision } from "../lib/api";
import { ESTADOS_MISION } from "../lib/cronica";
import { nubeConfigurada } from "../lib/supabase";
import { EditorInforme, InformeJugador, SELLO_INFORME } from "../components/Informe";

/* El tablón de la Hermandad, con el mismo aspecto que el del módulo de Foundry
   «HDA - Tablón de misiones»: marco de madera, corcho y los encargos clavados
   como notas de pergamino. Cada nota se despliega con todos los detalles; al
   pie, quién va y el botón de apuntarse (mientras siga abierta). Quien va,
   la entrega con un informe que revisa el máster (debajo del corcho). */

const GIROS = [-1.1, 0.7, -0.4, 1.2, 0.3]; // los mismos que en Foundry

export function Nota({ m, i, pie }: { m: Mision; i: number; pie?: React.ReactNode }) {
  const d = m.detalles ?? {};
  const renglones = ([
    ["Solicitante", d.solicitante], ["Región / ubicación", d.ubicacion], ["Tipo", d.tipo],
    ["Nivel recomendado", m.nivel], ["Grupo recomendado", d.grupo], ["Riesgo estimado", d.riesgo],
    ["Recompensa", m.recompensa],
  ] as [string, string | null | undefined][]).filter((x): x is [string, string] => !!x[1]);
  return (
    <article className={`nota-encargo encargo-${m.estado}`} style={{ "--giro": `${GIROS[i % GIROS.length]}deg` } as React.CSSProperties}>
      <details>
        <summary>
          <span className="chincheta" aria-hidden="true" />
          <span className="nota-tipo">{d.tipo || "Encargo"}</span>
          <span className="nota-codigo">{d.codigo || `HA-${String(i + 1).padStart(3, "0")}`}</span>
          <span className="nota-titulo">{m.titulo}</span>
          <span className="nota-resumen">{m.descripcion?.replace(/\n/g, " ") || "Consulta los detalles del encargo."}</span>
          <span className="nota-leer" aria-hidden="true"><span className="cerrado">Leer más ▾</span><span className="abierto">Leer menos ▴</span></span>
          <span className="nota-lugar">📍 {d.ubicacion || "Ubicación por determinar"}</span>
          <span className="nota-sellos">
            {m.estado !== "abierta" && <span className="nota-estado">{ESTADOS_MISION[m.estado]}</span>}
            <span className="nota-riesgo">Riesgo {d.riesgo || "desconocido"}</span>
          </span>
        </summary>
        <div className="nota-detalles">
          {renglones.map(([k, v]) => <p key={k}><b>{k}:</b> {v}</p>)}
          {m.descripcion && <div className="nota-descripcion">{m.descripcion}</div>}
          {d.observaciones && <p><b>Observaciones:</b> {d.observaciones}</p>}
          {d.restricciones && <p><b>Restricciones del gremio:</b> {d.restricciones}</p>}
          {d.fecha && <p><b>Publicada:</b> {d.fecha}</p>}
          {d.oficial && <p><b>Oficial responsable:</b> {d.oficial}</p>}
          {!renglones.length && !m.descripcion && <p>El gremio facilitará más información al aceptar el encargo.</p>}
        </div>
      </details>
      <div className="nota-pie">
        <span>
          {m.apuntados.length === 0 ? "Nadie apuntado" : `Van: ${m.apuntados.map((a) => a.nombre).join(", ")}`}
          {m.plazas ? ` · ${m.apuntados.length}/${m.plazas}` : ""}
        </span>
        {pie}
      </div>
    </article>
  );
}

/** El marco de madera y el corcho, con los encargos dentro (los pone quien lo usa). */
export function Corcho({ misiones, sub, abajo, children }: { misiones: { isLoading: boolean; isSuccess: boolean; error: Error | null; data?: { estado: string }[] }; sub?: React.ReactNode; abajo?: React.ReactNode; children: React.ReactNode }) {
  const lista = misiones.data ?? [];
  const abiertas = lista.filter((m) => m.estado === "abierta").length;
  return (
    <div className="tablon-hda">
      <header className="tablon-cabecera">
        <div className="tablon-blason" aria-hidden="true">✦</div>
        <div>
          <p className="tablon-antetitulo">Hermandad del Alba</p>
          <h1>Tablón de encargos</h1>
          <p>Solicitudes abiertas · {abiertas} {abiertas === 1 ? "aviso" : "avisos"}</p>
          {sub}
        </div>
        <div className="tablon-cinta">Disponibles</div>
      </header>
      <div className="tablon-marco">
        <div className="tablon-corcho">
          {misiones.isLoading && <p className="tablon-vacio">Cargando…</p>}
          {misiones.error && <p className="tablon-vacio">{misiones.error.message}</p>}
          {misiones.isSuccess && !lista.length && (
            <p className="tablon-vacio"><span aria-hidden="true">📜</span>No hay encargos clavados. Vuelve más tarde.</p>
          )}
          <section className="tablon-lista">{children}</section>
        </div>
      </div>
      {abajo}
    </div>
  );
}

/** Baja hasta un elemento cuando ya está pintado. */
const bajarA = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));

export function Tablon() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId" });
  const qc = useQueryClient();
  const misiones = useQuery({ queryKey: ["tablero", jugadorId], queryFn: () => tablero(jugadorId), enabled: nubeConfigurada, refetchInterval: 60_000 });
  const informes = useQuery({ queryKey: ["mis-informes", jugadorId], queryFn: () => misInformes(jugadorId), enabled: nubeConfigurada, refetchInterval: 60_000 });
  const apuntar = useMutation({
    mutationFn: ({ id, si }: { id: number; si: boolean }) => apuntarseMision(jugadorId, id, si),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tablero", jugadorId] }),
  });
  // El encargo cuyo informe se está escribiendo (el primero).
  const [escribiendo, setEscribiendo] = useState<Mision | null>(null);
  const lista = misiones.data ?? [];
  const infs = informes.data ?? [];
  const deMision = (id: number) => infs.find((x) => x.mision_id === id);

  return (
    <>
      <Corcho misiones={misiones} abajo={apuntar.error && <p className="error-claro">{apuntar.error.message}</p>}>
        {lista.map((m, i) => {
          const voy = m.apuntados.some((a) => a.id === jugadorId);
          const llena = !!m.plazas && m.apuntados.length >= m.plazas;
          const inf = deMision(m.id);
          return (
            <Nota
              key={m.id}
              m={m}
              i={i}
              pie={
                <span className="nota-botones">
                  {m.estado === "abierta" && !inf && (
                    <button
                      className={`nota-boton ${voy ? "voy" : ""}`}
                      disabled={apuntar.isPending || (!voy && llena)}
                      onClick={() => apuntar.mutate({ id: m.id, si: !voy })}
                    >
                      {voy ? "Borrarme" : llena ? "Sin plazas" : "Apuntarme"}
                    </button>
                  )}
                  {voy && !inf && m.estado !== "cumplida" && (
                    <button className="nota-boton" onClick={() => { setEscribiendo(m); bajarA("informe-nuevo"); }}>Entregar</button>
                  )}
                  {inf && (
                    <button className={`nota-boton voy informe-${inf.estado}`} onClick={() => bajarA(`informe-${m.id}`)}>{SELLO_INFORME[inf.estado]}</button>
                  )}
                </span>
              }
            />
          );
        })}
      </Corcho>

      {escribiendo && !deMision(escribiendo.id) && (
        <section id="informe-nuevo" className="pagina informe">
          <div className="informe-cabeza"><h2>Entregar «{escribiendo.titulo}»</h2></div>
          <EditorInforme jugadorId={jugadorId} misionId={escribiendo.id} titulo={escribiendo.titulo} alTerminar={() => setEscribiendo(null)} />
        </section>
      )}
      {infs.length > 0 && (
        <>
          <h2 className="reglas-campo-titulo">Informes de misión</h2>
          {infs.map((inf) => <InformeJugador key={inf.id} inf={inf} jugadorId={jugadorId} />)}
        </>
      )}
      {informes.error && <p className="error-claro">{informes.error.message}</p>}
    </>
  );
}
