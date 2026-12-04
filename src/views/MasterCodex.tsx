import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "@tanstack/react-router";
import "@fortawesome/fontawesome-free/css/fontawesome.min.css";
import "@fortawesome/fontawesome-free/css/solid.min.css";
import "../components/codex/codex.css";
import { Lector } from "../components/codex/Lector";
import {
  apuntarReciente, catalogoCodex, categoria, CATEGORIAS, codexMaster, enPetates, favoritos, lectoresCodex,
  ponerFavoritos, ponerLectorCodex, recientes, type Categoria, type FilaCodex,
} from "../lib/codex";
import { listarJugadores, nombrePj } from "../lib/api";
import { useSesion } from "../lib/sesion";

/* =============================================================================
   Codex HDA en el despacho: el catálogo entero (como en Foundry) y el lector.
   Los documentos vienen de Foundry (hermandad-sync); aquí no se editan. Lo que
   decide el máster en la app es quién más puede leerlos (una casilla por
   jugador), además de quien los tiene en el petate o los ve en Foundry.
   ============================================================================= */

type Conjunto = { tipo: "todos" } | { tipo: "favoritos" } | { tipo: "recientes" } | { tipo: "carpeta"; ruta: string[] | null };
type Nodo = { nombre: string; ruta: string[]; hijos: Map<string, Nodo>; docs: number; total: number };

const clave = (r: string[]) => r.join("\u0001");

/** El árbol de carpetas: cada carpeta con sus antecesores, y cuántos documentos cuelgan de ella. */
function arbol(docs: FilaCodex[]): Nodo {
  const raiz: Nodo = { nombre: "", ruta: [], hijos: new Map(), docs: 0, total: 0 };
  for (const d of docs) {
    let n = raiz;
    n.total++;
    d.carpeta.forEach((parte, i) => {
      if (!n.hijos.has(parte)) n.hijos.set(parte, { nombre: parte, ruta: d.carpeta.slice(0, i + 1), hijos: new Map(), docs: 0, total: 0 });
      n = n.hijos.get(parte)!;
      n.total++;
    });
    if (d.carpeta.length) n.docs++;
  }
  return raiz;
}

function Arbol({ nodo, nivel, actual, elegir }: { nodo: Nodo; nivel: number; actual: string | null; elegir: (r: string[]) => void }) {
  const hijos = [...nodo.hijos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  return (
    <>
      {hijos.map((h) => (
        <div key={h.nombre}>
          <button type="button" className={actual === clave(h.ruta) ? "actual" : ""} style={{ paddingLeft: 6 + nivel * 14 }} onClick={() => elegir(h.ruta)}>
            <i className={`fas ${h.hijos.size ? "fa-folder-open" : "fa-folder"}`} /> {h.nombre}
            <span className="codex-cuenta">{h.total}</span>
          </button>
          <Arbol nodo={h} nivel={nivel + 1} actual={actual} elegir={elegir} />
        </div>
      ))}
    </>
  );
}

export function MasterCodex() {
  const { esMaster, comprobando } = useSesion();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const cat = useQuery({ queryKey: ["codex-master"], queryFn: catalogoCodex, enabled: esMaster });
  const lectores = useQuery({ queryKey: ["codex-lectores"], queryFn: lectoresCodex, enabled: esMaster });
  const petates = useQuery({ queryKey: ["codex-petates"], queryFn: enPetates, enabled: esMaster });
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: esMaster });

  const [categoriaVista, setCategoriaVista] = useState<Categoria | "todas">("todas");
  const [busca, setBusca] = useState("");
  const [conjunto, setConjunto] = useState<Conjunto>({ tipo: "todos" });
  const [soloConDocs, setSoloConDocs] = useState(true);
  const [elegido, setElegido] = useState<string | null>(null);
  const [favs, setFavs] = useState(favoritos);
  const recs = useMemo(recientes, []);

  const docs = cat.data?.docs ?? [];
  const urls = cat.data?.recursos ?? {};
  const deCategoria = docs.filter((d) => categoriaVista === "todas" || d.categoria === categoriaVista);
  const q = busca.trim().toLocaleLowerCase("es");
  const filtrados = deCategoria.filter((d) => !q || [d.titulo, d.resumen, d.propietario, ...d.etiquetas, ...d.carpeta].join(" ").toLocaleLowerCase("es").includes(q));
  const raiz = useMemo(() => arbol(filtrados), [filtrados]);
  const sinCarpeta = filtrados.filter((d) => !d.carpeta.length);
  // Todas las carpetas (aunque estén vacías en esta categoría o búsqueda) o solo las ramas con documentos.
  const raizMostrada = soloConDocs ? raiz : arbol(docs);

  const enConjunto = (d: FilaCodex) =>
    conjunto.tipo === "todos" ? true
    : conjunto.tipo === "favoritos" ? favs.includes(d.id)
    : conjunto.tipo === "recientes" ? recs.includes(d.id)
    : conjunto.ruta === null ? d.carpeta.length === 0
    : clave(d.carpeta.slice(0, conjunto.ruta.length)) === clave(conjunto.ruta);
  const tira = filtrados.filter(enConjunto).sort((a, b) =>
    conjunto.tipo === "recientes" ? recs.indexOf(a.id) - recs.indexOf(b.id) : a.titulo.localeCompare(b.titulo, "es"));
  const titulo = conjunto.tipo === "todos" ? "Todos los documentos" : conjunto.tipo === "favoritos" ? "Favoritos"
    : conjunto.tipo === "recientes" ? "Recientes" : conjunto.ruta === null ? "Sin carpeta" : conjunto.ruta.join(" › ");
  const sel = docs.find((d) => d.id === elegido) ?? tira[0] ?? null;
  const escena = sel ? urls[sel.escena ?? ""] ?? urls[sel.portada ?? ""] : null;

  const poner = useMutation({
    mutationFn: ({ jugador, si }: { jugador: string; si: boolean }) => ponerLectorCodex(sel!.id, jugador, si),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["codex-lectores"] }),
  });

  if (!comprobando && !esMaster) return <Navigate to="/master" />;
  const deCampana = (jugadores.data ?? []).filter((j) => j.activo && !j.pnj);
  const esFav = sel ? favs.includes(sel.id) : false;
  const alternarFav = () => {
    if (!sel) return;
    const nuevos = esFav ? favs.filter((x) => x !== sel.id) : [...favs, sel.id];
    setFavs(nuevos);
    ponerFavoritos(nuevos);
  };
  const conjuntoActual = conjunto.tipo === "carpeta" ? (conjunto.ruta === null ? "\u0000" : clave(conjunto.ruta)) : null;

  return (
    <div className="codex-catalogo">
      {escena && <img className="codex-escena" src={escena} alt="" />}
      <header className="codex-barra">
        <Link to="/master" className="codex-boton" title="Despacho"><i className="fas fa-arrow-left" /> <span className="solo-ancho">Despacho</span></Link>
        <h1 className="codex-titulo">Codex HDA</h1>
        <div className="codex-categorias">
          <button type="button" className={categoriaVista === "todas" ? "activo" : ""} onClick={() => setCategoriaVista("todas")}>Todo</button>
          {CATEGORIAS.map((c) => (
            <button type="button" key={c.clave} className={categoriaVista === c.clave ? "activo" : ""} onClick={() => setCategoriaVista(c.clave)}>{c.nombre}</button>
          ))}
        </div>
      </header>

      <div className="codex-zonas">
        <aside className="codex-panel">
          <input className="codex-busca" type="search" placeholder="Buscar por título, etiqueta, carpeta…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <div className="codex-accesos">
            <button type="button" className={`codex-boton ${conjunto.tipo === "favoritos" ? "activo" : ""}`} onClick={() => setConjunto({ tipo: "favoritos" })} title="Favoritos"><i className="fas fa-star" /></button>
            <button type="button" className={`codex-boton ${conjunto.tipo === "recientes" ? "activo" : ""}`} onClick={() => setConjunto({ tipo: "recientes" })} title="Recientes"><i className="fas fa-clock" /></button>
            <button type="button" className={`codex-boton ${conjunto.tipo === "todos" ? "activo" : ""}`} onClick={() => setConjunto({ tipo: "todos" })} title="Todos"><i className="fas fa-th" /></button>
          </div>
          <label className="codex-casilla"><input type="checkbox" checked={soloConDocs} onChange={(e) => setSoloConDocs(e.target.checked)} /> Solo carpetas con documentos</label>
          <div className="codex-arbol">
            <Arbol nodo={raizMostrada} nivel={0} actual={conjuntoActual} elegir={(r) => setConjunto({ tipo: "carpeta", ruta: r })} />
            {(sinCarpeta.length > 0 || !soloConDocs) && (
              <button type="button" className={conjuntoActual === "\u0000" ? "actual" : ""} onClick={() => setConjunto({ tipo: "carpeta", ruta: null })}>
                <i className="fas fa-inbox" /> Sin carpeta <span className="codex-cuenta">{sinCarpeta.length}</span>
              </button>
            )}
          </div>
          {cat.isLoading && <p className="codex-nota">Cargando…</p>}
          {cat.error && <p className="codex-nota">{cat.error.message}</p>}
          {cat.data && !docs.length && (
            <p className="codex-nota">Aún no ha llegado ningún documento. Se copian desde el Codex de Foundry cuando el máster abre el mundo con hermandad-sync 1.3 o superior.</p>
          )}
        </aside>

        {sel && (
          <aside className="codex-panel codex-ficha">
            <h2>{sel.titulo}</h2>
            <dl>
              <dt>Tipo</dt><dd>{categoria(sel.categoria).uno}</dd>
              <dt>Carpeta</dt><dd>{sel.carpeta.length ? sel.carpeta.join(" › ") : "Sin carpeta"}</dd>
              <dt>Páginas</dt><dd>{sel.paginas.length}</dd>
              <dt>Propietario</dt><dd>{sel.propietario || "Sin indicar"}</dd>
            </dl>
            {sel.etiquetas.length > 0 && <div>{sel.etiquetas.map((t) => <span key={t} className="codex-etiqueta">{t}</span>)}</div>}
            {sel.resumen && <p>{sel.resumen}</p>}
            <div className="codex-accesos">
              <button type="button" className="codex-boton" onClick={() => { apuntarReciente(sel.id); navigate({ to: "/master/codex/$docId", params: { docId: sel.id } }); }}>
                <i className="fas fa-book-open" /> Abrir
              </button>
              <button type="button" className={`codex-boton ${esFav ? "activo" : ""}`} onClick={alternarFav} title={esFav ? "Quitar de favoritos" : "Añadir a favoritos"}><i className="fas fa-star" /></button>
            </div>

            <div className="codex-seccion">
              <h3>Quién puede leerlo en la app</h3>
              {deCampana.map((j) => {
                const marcado = (lectores.data ?? []).some((l) => l.documento_id === sel.id && l.jugador_id === j.id);
                const enFoundry = sel.lectores_foundry.includes(j.id);
                const objeto = (petates.data ?? []).find((p) => p.codex_id === sel.id && p.jugador_id === j.id);
                return (
                  <div key={j.id}>
                    <label className="codex-casilla">
                      <input type="checkbox" checked={marcado} disabled={poner.isPending} onChange={(e) => poner.mutate({ jugador: j.id, si: e.target.checked })} />
                      {nombrePj(j)}
                    </label>
                    {(enFoundry || objeto) && (
                      <p className="codex-nota" style={{ marginLeft: 22 }}>
                        {[objeto && `lo lleva en el petate («${objeto.item}»)`, enFoundry && "tiene permiso en Foundry"].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                );
              })}
              <p className="codex-nota">
                También lo lee quien lleve su objeto en el petate, a quien se haya dado permiso en el diario en Foundry (a cada uno; el permiso por defecto no cuenta) y quien esté invitado a una lectura compartida.
                {sel.solo_inventario && " En Foundry está marcado para leerse solo desde su objeto."}
              </p>
            </div>
          </aside>
        )}
      </div>

      <footer className="codex-tira">
        <span className="codex-tira-titulo">{titulo} · {tira.length}</span>
        <div className="codex-miniaturas">
          {tira.map((d) => {
            const img = urls[d.portada ?? ""] ?? urls[d.escena ?? ""];
            return (
              <button type="button" key={d.id} className={`codex-miniatura ${sel?.id === d.id ? "actual" : ""}`} onClick={() => setElegido(d.id)} onDoubleClick={() => { apuntarReciente(d.id); navigate({ to: "/master/codex/$docId", params: { docId: d.id } }); }} title={d.titulo}>
                {img ? <img src={img} alt="" loading="lazy" /> : <span className="codex-sin-imagen">✦</span>}
                <span>{d.titulo}</span>
              </button>
            );
          })}
          {!tira.length && cat.data && <p className="codex-nota">No hay documentos aquí.</p>}
        </div>
      </footer>
    </div>
  );
}

/** El lector, desde el despacho. */
export function MasterCodexLector() {
  const { docId } = useParams({ from: "/master/codex/$docId" });
  const { esMaster, comprobando } = useSesion();
  const navigate = useNavigate();
  const doc = useQuery({ queryKey: ["codex-doc-master", docId], queryFn: () => codexMaster(docId), enabled: esMaster });
  if (!comprobando && !esMaster) return <Navigate to="/master" />;
  const volver = () => navigate({ to: "/master/codex" });
  if (!doc.data) {
    return (
      <div className="codex-lector">
        <header className="codex-barra"><button type="button" className="codex-boton" onClick={volver}><i className="fas fa-arrow-left" /> Catálogo</button></header>
        <p className="codex-nota" style={{ padding: 16 }}>{doc.error?.message ?? "Cargando…"}</p>
      </div>
    );
  }
  return <Lector doc={doc.data} onCerrar={volver} cerrarTexto="Catálogo" compartir={{ jugadorId: null }} />;
}
