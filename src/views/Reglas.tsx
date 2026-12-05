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

/* Las reglas de la campaña: el compendio de PF1e (reglas/*.md, subido con
   scripts/reglas-subir.mjs) y lo que escriba el máster, con el formato de
   Discord, por categorías. El jugador lo lee plegado, con índice y buscador.
   Un apartado oculto es un borrador (o una regla de la casa sin activar): solo
   lo ve el máster. */

const SIN_CATEGORIA = "Otras";
/** Los apartados agrupados por categoría, en el orden en que sale cada una. */
function porCategoria<T extends Regla>(rs: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of rs) {
    const c = r.categoria?.trim() || SIN_CATEGORIA;
    m.set(c, [...(m.get(c) ?? []), r]);
  }
  return [...m];
}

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
        {porCategoria(vistas).map(([c, rs]) => (
          <div key={c} className="reglas-grupo">
            <h3>{c}</h3>
            <ul>
              {rs.map((r) => (
                <li key={r.id}><button type="button" className="enlace" onClick={() => ir(r.id)}>{r.titulo}</button></li>
              ))}
            </ul>
          </div>
        ))}
        {q && !vistas.length && <p className="nota">Nada que diga «{buscar.trim()}».</p>}
      </section>
      {porCategoria(vistas).map(([c, rs]) => (<div key={c} className="reglas-categoria"><h2 className="reglas-categoria-titulo">{c}</h2>{rs.map((r) => (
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
      ))}</div>))}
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

function Editor({ r, siguiente, categorias, alCerrar }: { r?: ReglaMaster; siguiente: number; categorias: string[]; alCerrar: () => void }) {
  const qc = useQueryClient();
  const [titulo, setTitulo] = useState(r?.titulo ?? "");
  const [texto, setTexto] = useState(r?.texto ?? "");
  const [categoria, setCategoria] = useState(r?.categoria ?? "");
  const refrescar = () => qc.invalidateQueries({ queryKey: ["reglas-master"] });
  const guardar = useMutation({
    mutationFn: () => guardarRegla({ id: r?.id, titulo: titulo.trim(), texto, categoria: categoria.trim() || null, orden: r?.orden ?? siguiente, visible: r?.visible ?? false }),
    onSuccess: () => { refrescar(); alCerrar(); },
  });
  const borrar = useMutation({ mutationFn: () => borrarRegla(r!.id), onSuccess: () => { refrescar(); alCerrar(); } });
  const cambiado = titulo.trim() !== (r?.titulo ?? "") || texto !== (r?.texto ?? "") || categoria.trim() !== (r?.categoria ?? "");
  return (
    <form className="form-master" onSubmit={(e) => { e.preventDefault(); if (titulo.trim() && cambiado) guardar.mutate(); }}>
      <label>
        <span className="etiqueta">Título</span>
        <input className="campo" value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} placeholder="Tiradas, Descansos, Cómo se escribe…" />
      </label>
      <label>
        <span className="etiqueta">Categoría</span>
        <input className="campo" value={categoria} maxLength={60} list="reglas-categorias" onChange={(e) => setCategoria(e.target.value)} placeholder="Combate, Magia, Casa…" />
        <datalist id="reglas-categorias">{categorias.map((c) => <option key={c} value={c} />)}</datalist>
      </label>
      {r?.clave && <p className="nota">Es del compendio de PF1e (reglas/{r.clave}.md): si se vuelve a subir, lo cambiado aquí se pisa. Mejor corregirlo en el fichero.</p>}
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
  const grupos = porCategoria(lista);
  const categorias = grupos.map(([c]) => c);
  // Subir o bajar dentro de su categoría: se cambian el orden con el vecino.
  const intercambiar = (a: ReglaMaster, b: ReglaMaster) =>
    mover.mutate(a.orden === b.orden ? [{ id: a.id, orden: b.orden - 1 }] : [{ id: a.id, orden: b.orden }, { id: b.id, orden: a.orden }]);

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

      {editando === "nueva" && <section className="pagina reglas-nueva"><Editor siguiente={siguiente} categorias={categorias} alCerrar={() => setEditando(null)} /></section>}

      {!reglas.data && <p className="tenue-claro">{reglas.error?.message ?? "Cargando…"}</p>}
      {previa ? (
        <ListaReglas reglas={lista.filter((r) => r.visible)} />
      ) : (
        grupos.map(([c, rs]) => (
          <details key={c} className="pagina reglas-grupo-master" open={rs.some((r) => r.id === editando)}>
            <summary><h2>{c}</h2> <span className="etiqueta">{rs.filter((r) => r.visible).length}/{rs.length} visibles</span></summary>
            {rs.map((r, i) => (
          <section key={r.id} className={`regla-master ${r.visible ? "" : "oculta"}`}>
            {editando === r.id ? (
              <Editor r={r} siguiente={siguiente} categorias={categorias} alCerrar={() => setEditando(null)} />
            ) : (
              <>
                <div className="fila regla-cabeza">
                  <Ojo estado={r.visible ? "propia" : false} que={`«${r.titulo}»`} ocupado={ver.isPending} onCambiar={() => ver.mutate(r)} />
                  <b className="regla-titulo">{r.titulo}</b>
                  <button type="button" className="quitar" title="Subir" disabled={i === 0 || mover.isPending} onClick={() => intercambiar(r, rs[i - 1])}>↑</button>
                  <button type="button" className="quitar" title="Bajar" disabled={i === rs.length - 1 || mover.isPending} onClick={() => intercambiar(r, rs[i + 1])}>↓</button>
                  <button type="button" className="boton chico secundario" disabled={editando !== null} onClick={() => setEditando(r.id)}>Editar</button>
                </div>
                <p className="nota">
                  {r.visible ? "Visible" : "Oculto"} · {r.texto.trim() ? `${sinFormato(r.texto).slice(0, 120)}${r.texto.length > 120 ? "…" : ""}` : "sin texto"}
                </p>
              </>
            )}
          </section>
            ))}
          </details>
        ))
      )}
      {(ver.error ?? mover.error) && <p className="error">{(ver.error ?? mover.error)!.message}</p>}
    </main>
  );
}
