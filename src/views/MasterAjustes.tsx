import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import { crearJugador, deBaja as estaDeBaja, fichasDe, listarJugadores, type Jugador } from "../lib/api";
import { CAMPANA } from "../lib/campana";
import { useSesion } from "../lib/sesion";
import { Avisos } from "../components/Avisos";
import { Colores, COLORES } from "../components/Colores";

/* Configuración (/master/ajustes): lo que se toca de vez en cuando, fuera del
   despacho para que no tape las fichas. Canales, Discord y Foundry; añadir
   jugadores y los que están de baja. */

function NuevoJugador({ existentes }: { existentes: Jugador[] }) {
  const qc = useQueryClient();
  const campana = { id: CAMPANA, nombre: "la Hermandad" };
  const libre = COLORES.find((c) => !existentes.some((j) => j.color?.toLowerCase() === c.toLowerCase())) ?? COLORES[0];
  const [nombre, setNombre] = useState("");
  const [color, setColor] = useState(libre);
  const [hecho, setHecho] = useState<Jugador | null>(null);
  const crear = useMutation({
    mutationFn: () => crearJugador(nombre, color, campana.id, existentes),
    onSuccess: (j) => {
      setHecho(j);
      setNombre("");
      qc.invalidateQueries({ queryKey: ["jugadores"] });
    },
  });
  useEffect(() => setColor(libre), [libre]);

  return (
    <details className="pagina plegable">
      <summary>
        <h2>Añadir jugador</h2>
        <span className="tenue">{campana.nombre}</span>
      </summary>
      <form
        className="nuevo-jugador"
        onSubmit={(e) => {
          e.preventDefault();
          setHecho(null);
          if (nombre.trim()) crear.mutate();
        }}
      >
        <input className="campo" placeholder="Nombre del jugador" maxLength={40} value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <Colores valor={color} onCambio={setColor} />
        <button className="boton" disabled={!nombre.trim() || crear.isPending}>{crear.isPending ? "Añadiendo…" : "Añadir"}</button>
        {crear.error && <p className="error">{crear.error.message}</p>}
        {hecho && (
          <p className="ok">
            {hecho.nombre} ya puede elegirse en la portada, dentro de {campana.nombre}.{" "}
            <Link to="/master/$jugadorId" params={{ jugadorId: hecho.id }}>Abrir su ficha</Link> para rellenarla o traerla de Foundry.
          </p>
        )}
      </form>
    </details>
  );
}

export function MasterAjustes() {
  const { sesion, esMaster, comprobando } = useSesion();
  const todos = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: esMaster });
  if (comprobando) return <main className="pantalla"><p className="tenue-claro">Comprobando…</p></main>;
  if (!sesion || !esMaster) return <Navigate to="/master" />;
  // Una entrada por persona sin ninguna ficha activa (las guardadas de alguien de alta van en su página).
  const deBaja = (todos.data ?? []).filter((j, _i, xs) => estaDeBaja(j, xs) && fichasDe(j, xs)[0]?.id === j.id);

  return (
    <main className="pantalla">
      <header className="cabecera">
        <Link to="/master" className="enlace-tenue">← Despacho</Link>
        <h1>Configuración</h1>
        <p className="sub">Conexiones y jugadores: lo que se toca de vez en cuando.</p>
      </header>

      <Avisos master />

      <Link to="/master/conexiones" className="pagina contador">
        <span className="contador-num">⚙</span>
        <span>
          <span className="jugador-nombre">Canales, Discord y Foundry</span>
          <span className="jugador-meta">Qué canal va con cuál, quién es quién en Discord, los PNJ de cada canal y la cola de Foundry</span>
        </span>
      </Link>

      <h2 className="reglas-campo-titulo">Jugadores</h2>
      {todos.data && <NuevoJugador existentes={todos.data} />}
      <details className="pagina plegable">
        <summary>
          <h2>De baja</h2>
          <span className="tenue">{deBaja.length}</span>
        </summary>
        {deBaja.length === 0 ? (
          <p className="nota">Nadie. Para dar de baja a alguien, entra en su ficha desde el despacho.</p>
        ) : (
          <>
            <p className="nota">No aparecen en la portada ni pueden usar la app. Sus datos se conservan: entra para darles de alta otra vez.</p>
            {deBaja.map((j) => (
              <p key={j.id} className="fila">
                <span>{j.nombre}{fichasDe(j, todos.data ?? []).length > 1 && <span className="tenue-inline"> · {fichasDe(j, todos.data ?? []).length} fichas</span>}</span>
                <Link to="/master/$jugadorId" params={{ jugadorId: j.id }} className="boton chico secundario">Abrir</Link>
              </p>
            ))}
          </>
        )}
      </details>
    </main>
  );
}
