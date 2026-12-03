import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import { borrarMision, guardarMision, listarJugadores, misionesMaster, type MisionMaster } from "../lib/api";
import { CAMPANA } from "../lib/campana";
import { ESTADOS_MISION, type EstadoMision } from "../lib/cronica";
import { useSesion } from "../lib/sesion";


/* El tablón de la Hermandad, desde el despacho. Una misión oculta no la ve nadie
   (ni sale a Discord) hasta marcarla como visible. */

type Borrador = { id?: number; titulo: string; descripcion: string; recompensa: string; nivel: string; plazas: string; estado: EstadoMision; visible: boolean; orden: string };

const aBorrador = (m?: MisionMaster): Borrador => ({
  id: m?.id,
  titulo: m?.titulo ?? "",
  descripcion: m?.descripcion ?? "",
  recompensa: m?.recompensa ?? "",
  nivel: m?.nivel ?? "",
  plazas: m?.plazas ? String(m.plazas) : "",
  estado: m?.estado ?? "abierta",
  visible: m?.visible ?? false,
  orden: String(m?.orden ?? 0),
});

function Formulario({ m, alGuardar }: { m?: MisionMaster; alGuardar?: () => void }) {
  const qc = useQueryClient();
  const [b, setB] = useState<Borrador>(() => aBorrador(m));
  const poner = (c: Partial<Borrador>) => setB((x) => ({ ...x, ...c }));
  const guardar = useMutation({
    mutationFn: () =>
      guardarMision({
        id: b.id,
        campana_id: CAMPANA,
        titulo: b.titulo.trim(),
        descripcion: b.descripcion.trim() || null,
        recompensa: b.recompensa.trim() || null,
        nivel: b.nivel.trim() || null,
        plazas: Number(b.plazas) > 0 ? Math.min(20, Number(b.plazas)) : null,
        estado: b.estado,
        visible: b.visible,
        orden: Number(b.orden) || 0,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["misiones-master"] });
      if (!b.id) setB(aBorrador());
      alGuardar?.();
    },
  });
  const borrar = useMutation({
    mutationFn: () => borrarMision(b.id!),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["misiones-master"] }),
  });

  // Los encargos del tablón de Foundry se editan allí: aquí solo se miran.
  const deFoundry = !!m?.foundry_ref;
  return (
    <form className="formulario-mision" onSubmit={(e) => { e.preventDefault(); if (b.titulo.trim() && !deFoundry) guardar.mutate(); }}>
      {deFoundry && <p className="nota">Viene del tablón de Foundry (HDA - Tablón de misiones): se edita allí y aquí se actualiza solo. Se ve si está Disponible o En curso.</p>}
      <fieldset disabled={deFoundry} className="sin-marco">
      <input className="campo nombre" placeholder="Título de la misión" maxLength={120} value={b.titulo} onChange={(e) => poner({ titulo: e.target.value })} />
      <textarea className="campo" rows={4} maxLength={4000} placeholder="Lo que pone el cartel" value={b.descripcion} onChange={(e) => poner({ descripcion: e.target.value })} />
      <div className="rejilla-campos">
        <label><span className="etiqueta">Recompensa</span><input className="campo" maxLength={300} value={b.recompensa} onChange={(e) => poner({ recompensa: e.target.value })} /></label>
        <label><span className="etiqueta">Nivel</span><input className="campo" maxLength={40} placeholder="3-5" value={b.nivel} onChange={(e) => poner({ nivel: e.target.value })} /></label>
        <label><span className="etiqueta">Plazas</span><input className="campo cifra" inputMode="numeric" placeholder="Sin límite" value={b.plazas} onChange={(e) => poner({ plazas: e.target.value.replace(/\D/g, "") })} /></label>
        <label>
          <span className="etiqueta">Estado</span>
          <select className="campo" value={b.estado} onChange={(e) => poner({ estado: e.target.value as EstadoMision })}>
            {Object.entries(ESTADOS_MISION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label><span className="etiqueta">Orden</span><input className="campo cifra" inputMode="numeric" value={b.orden} onChange={(e) => poner({ orden: e.target.value.replace(/[^0-9-]/g, "") })} /></label>
      </div>
      <label className="casilla-linea">
        <input type="checkbox" checked={b.visible} onChange={(e) => poner({ visible: e.target.checked })} /> Clavada en el tablón (la ven los jugadores y sale en Discord)
      </label>
      </fieldset>
      <div className="fila" hidden={deFoundry}>
        <button className="boton chico" disabled={!b.titulo.trim() || guardar.isPending}>{guardar.isPending ? "Guardando…" : b.id ? "Guardar" : "Añadir misión"}</button>
        {b.id && (
          <button type="button" className="boton chico secundario" disabled={borrar.isPending} onClick={() => confirm(`¿Borrar «${b.titulo}»? Se borra también de Discord.`) && borrar.mutate()}>
            Borrar
          </button>
        )}
      </div>
      {(guardar.error ?? borrar.error) && <p className="error">{(guardar.error ?? borrar.error)!.message}</p>}
    </form>
  );
}

export function MasterTablon() {
  const { sesion, esMaster, comprobando } = useSesion();
  const misiones = useQuery({ queryKey: ["misiones-master"], queryFn: () => misionesMaster(CAMPANA), enabled: esMaster, refetchInterval: 60_000 });
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: esMaster });

  if (comprobando) return <main className="pantalla"><p className="tenue-claro">Comprobando…</p></main>;
  if (!sesion || !esMaster) return <Navigate to="/master" />;
  const nombre = (id: string) => jugadores.data?.find((j) => j.id === id)?.nombre ?? id;

  return (
    <main className="pantalla">
      <header className="cabecera">
        <Link to="/master" className="enlace-tenue">← Despacho</Link>
        <h1>Tablón de encargos</h1>
        <p className="sub">Las misiones ocultas no las ve nadie hasta clavarlas.</p>
      </header>

      <details className="pagina plegable">
        <summary><h2>Nueva misión</h2></summary>
        <Formulario />
      </details>

      {misiones.isLoading && <p className="tenue-claro">Cargando…</p>}
      {misiones.error && <p className="error-claro">{misiones.error.message}</p>}
      {misiones.data?.map((m) => (
        <details key={m.id} className={`pagina plegable ${m.visible ? "" : "oculta"}`}>
          <summary>
            <h2>{m.titulo}</h2>
            <span className="tenue">
              {m.foundry_ref ? "Foundry · " : ""}{ESTADOS_MISION[m.estado]}
              {m.visible ? "" : " · oculta"}
              {m.apuntados.length ? ` · ${m.apuntados.map(nombre).join(", ")}` : ""}
            </span>
          </summary>
          <Formulario m={m} />
        </details>
      ))}
    </main>
  );
}
