import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { borrarRegla, guardarRegla, ordenarReglas, reglasJugador, reglasMaster, type Regla, type ReglaMaster } from "../lib/api";
import { nubeConfigurada } from "../lib/supabase";
import { useSesion } from "../lib/sesion";
import { haceCuanto } from "../lib/formato";
import { sinFormato } from "../lib/discordmd";
import { CampoTexto, TextoDiscord } from "../components/TextoDiscord";
import { Ojo } from "../components/Ojo";

/* Las reglas de la campaña: apartados que escribe el máster (con el formato de
   Discord) y que el jugador lee plegados, con un índice y un buscador. Un
   apartado oculto es un borrador: solo lo ve el máster. */

const normal = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Índice, buscador y apartados plegables. Lo usan el jugador y la vista previa del máster. */
function ListaReglas({ reglas, pie }: { reglas: Regla[]; pie?: (r: Regla) => React.ReactNode }) {
  const [buscar, setBuscar] = useState("");
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const q = normal(buscar.trim());
  const vistas = useMemo(() => (q ? reglas.filter((r) => normal(r.titulo).includes(q) || normal(sinFormato(r.texto)).includes(q)) : reglas), [reglas, q]);
  const ir = (id: number) => {
    setAbiertos((s) => new Set(s).add(id));
    requestAnimationFrame(() => document.getElementById(`regla-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  if (!reglas.length) return <section className="pagina"><h2>Reglas</h2><p className="nota">Todavía no hay reglas escritas.</p></section>;
  return (
    <>
      <section className="pagina reglas-indice">
        <h2>Reglas</h2>
        {reglas.length > 3 && (
          <input className="campo" type="search" placeholder="Buscar en las reglas…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        )}
        <ol>
          {vistas.map((r) => (
            <li key={r.id}><button type="button" className="enlace" onClick={() => ir(r.id)}>{r.titulo}</button></li>
          ))}
        </ol>
        {q && !vistas.length && <p className="nota">Nada que diga «{buscar.trim()}».</p>}
      </section>
      {vistas.map((r) => (
        <details
          key={r.id}
          id={`regla-${r.id}`}
          className="pagina regla"
          open={!!q || abiertos.has(r.id)}
          onToggle={(e) => {
            const abierto = (e.currentTarget as HTMLDetailsElement).open;
            if (q) return; // buscando, todo abierto
            setAbiertos((s) => {
              const n = new Set(s);
              if (abierto) n.add(r.id); else n.delete(r.id);
              return n;
            });
          }}
        >
          <summary><h2>{r.titulo}</h2></summary>
          {r.texto.trim() ? <TextoDiscord className="regla-texto" texto={r.texto} /> : <p className="nota">Sin texto todavía.</p>}
          <p className="regla-meta etiqueta">Actualizado {haceCuanto(r.updated_at)}</p>
          {pie?.(r)}
        </details>
      ))}
    </>
  );
}

/** El jugador: /j/<id>/reglas. */
export function Reglas() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId/reglas" });
  const reglas = useQuery({ queryKey: ["reglas", jugadorId], queryFn: () => reglasJugador(jugadorId), enabled: nubeConfigurada });
  return (
    <div className="reglas">
      {reglas.data ? <ListaReglas reglas={reglas.data} /> : <p className="tenue-claro">{reglas.error?.message ?? "Cargando…"}</p>}
    </div>
  );
}

/* ---------------------------------------------------------- el máster -- */

function Editor({ r, siguiente, alCerrar }: { r?: ReglaMaster; siguiente: number; alCerrar: () => void }) {
  const qc = useQueryClient();
  const [titulo, setTitulo] = useState(r?.titulo ?? "");
  const [texto, setTexto] = useState(r?.texto ?? "");
  const refrescar = () => qc.invalidateQueries({ queryKey: ["reglas-master"] });
  const guardar = useMutation({
    mutationFn: () => guardarRegla({ id: r?.id, titulo: titulo.trim(), texto, orden: r?.orden ?? siguiente, visible: r?.visible ?? false }),
    onSuccess: () => { refrescar(); alCerrar(); },
  });
  const borrar = useMutation({ mutationFn: () => borrarRegla(r!.id), onSuccess: () => { refrescar(); alCerrar(); } });
  const cambiado = titulo.trim() !== (r?.titulo ?? "") || texto !== (r?.texto ?? "");
  return (
    <form className="form-master" onSubmit={(e) => { e.preventDefault(); if (titulo.trim() && cambiado) guardar.mutate(); }}>
      <label>
        <span className="etiqueta">Título</span>
        <input className="campo" value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} placeholder="Tiradas, Descansos, Cómo se escribe…" />
      </label>
      <CampoTexto etiqueta="Texto" valor={texto} cambiar={setTexto} rows={12} maxLength={20000}
        placeholder={"## Subtítulo\nTexto con **negrita**, *cursiva* y listas:\n- una cosa\n- otra"} />
      {(guardar.error ?? borrar.error) && <p className="error">{(guardar.error ?? borrar.error)!.message}</p>}
      <div className="fila acciones-pie">
        {r ? (
          <button type="button" className="boton chico secundario" disabled={borrar.isPending}
            onClick={() => confirm(`¿Borrar «${r.titulo}»?`) && borrar.mutate()}>Borrar</button>
        ) : <span />}
        <div className="fila">
          <button type="button" className="boton chico secundario" onClick={alCerrar}>Cancelar</button>
          <button type="submit" className="boton chico" disabled={!titulo.trim() || !cambiado || guardar.isPending}>
            {guardar.isPending ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </form>
  );
}

/** El despacho: /master/reglas. Los apartados, con su ojo (visible u oculto), orden y edición; y cómo lo ven los jugadores. */
export function MasterReglas() {
  const { sesion, esMaster, comprobando } = useSesion();
  const qc = useQueryClient();
  const reglas = useQuery({ queryKey: ["reglas-master"], queryFn: reglasMaster, enabled: esMaster });
  const [editando, setEditando] = useState<number | "nueva" | null>(null);
  const [previa, setPrevia] = useState(false);
  const refrescar = () => qc.invalidateQueries({ queryKey: ["reglas-master"] });
  const ver = useMutation({ mutationFn: (r: ReglaMaster) => guardarRegla({ ...r, visible: !r.visible }), onSuccess: refrescar });
  const mover = useMutation({ mutationFn: ordenarReglas, onSuccess: refrescar });

  if (comprobando) return <main className="pantalla"><p className="tenue-claro">Comprobando…</p></main>;
  if (!sesion || !esMaster) return <Navigate to="/master" />;

  const lista = reglas.data ?? [];
  const siguiente = lista.reduce((n, r) => Math.max(n, r.orden), 0) + 1;
  // Subir o bajar: se renumeran todos (1, 2, 3…) con el cambio hecho.
  const intercambiar = (i: number, j: number) => {
    const xs = [...lista];
    [xs[i], xs[j]] = [xs[j], xs[i]];
    mover.mutate(xs.flatMap((r, k) => (r.orden === k + 1 ? [] : [{ id: r.id, orden: k + 1 }])));
  };

  return (
    <main className="pantalla">
      <header className="cabecera">
        <Link to="/master" className="enlace-tenue">← Despacho</Link>
        <h1>Reglas</h1>
        <p className="sub">Los apartados con el ojo abierto los leen los jugadores; los cerrados son borradores.</p>
      </header>

      <div className="fila reglas-botones">
        <button type="button" className="boton chico" disabled={editando !== null} onClick={() => setEditando("nueva")}>+ Nuevo apartado</button>
        <button type="button" className="boton chico claro" onClick={() => setPrevia((x) => !x)}>
          {previa ? "Editar" : "Ver como los jugadores"}
        </button>
      </div>

      {editando === "nueva" && <section className="pagina reglas-nueva"><Editor siguiente={siguiente} alCerrar={() => setEditando(null)} /></section>}

      {!reglas.data && <p className="tenue-claro">{reglas.error?.message ?? "Cargando…"}</p>}
      {previa ? (
        <ListaReglas reglas={lista.filter((r) => r.visible)} />
      ) : (
        lista.map((r, i) => (
          <section key={r.id} className={`pagina regla-master ${r.visible ? "" : "oculta"}`}>
            {editando === r.id ? (
              <Editor r={r} siguiente={siguiente} alCerrar={() => setEditando(null)} />
            ) : (
              <>
                <div className="fila regla-cabeza">
                  <Ojo estado={r.visible ? "propia" : false} que={`«${r.titulo}»`} ocupado={ver.isPending} onCambiar={() => ver.mutate(r)} />
                  <b className="regla-titulo">{r.titulo}</b>
                  <button type="button" className="quitar" title="Subir" disabled={i === 0 || mover.isPending} onClick={() => intercambiar(i, i - 1)}>↑</button>
                  <button type="button" className="quitar" title="Bajar" disabled={i === lista.length - 1 || mover.isPending} onClick={() => intercambiar(i, i + 1)}>↓</button>
                  <button type="button" className="boton chico secundario" disabled={editando !== null} onClick={() => setEditando(r.id)}>Editar</button>
                </div>
                <p className="nota">
                  {r.visible ? "Visible" : "Oculto"} · {r.texto.trim() ? `${sinFormato(r.texto).slice(0, 120)}${r.texto.length > 120 ? "…" : ""}` : "sin texto"}
                </p>
              </>
            )}
          </section>
        ))
      )}
      {(ver.error ?? mover.error) && <p className="error">{(ver.error ?? mover.error)!.message}</p>}
    </main>
  );
}
