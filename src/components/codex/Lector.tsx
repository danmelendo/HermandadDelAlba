import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import "@fortawesome/fontawesome-free/css/fontawesome.min.css";
import "@fortawesome/fontawesome-free/css/solid.min.css";
import "./codex.css";
import { ponerFuentesCodex } from "./fuentes";
import { useQuery } from "@tanstack/react-query";
import { listarJugadores, nombrePj } from "../../lib/api";
import {
  abrirLectura, areaLibro, areaUnica, categoria, cerrarLectura, limpiarHtml, moverLectura, verLectura, marcadores, ponerMarcadores, proporcion, textoDe, urlDe,
  type Area, type DocCodex, type Marcador, type PaginaCodex,
} from "../../lib/codex";

/* =============================================================================
   El lector del Codex HDA, igual que el de Foundry: cada documento conserva la
   proporción de su plantilla y se pinta a un tamaño lógico fijo (1200 px el
   libro abierto, 900 la página única, 760 la portada) que luego se escala
   entero: fondo, texto e imágenes juntos. Así se ve igual a cualquier tamaño.

   Libros: portada → pliego (izquierda vacía, página 1) → 2–3, 4–5… →
   contraportada. Con «una página» se ve media plantilla. El resto: la imagen
   de apertura y una página cada vez.
   ============================================================================= */

ponerFuentesCodex();

const ZOOM_MIN = 60, ZOOM_MAX = 200, ZOOM_PASO = 10;
const inicioPliego = (i: number) => (i <= 0 ? 0 : 1 + Math.floor((i - 1) / 2) * 2);

type Vista =
  | { tipo: "portada" | "contraportada"; ruta: string | null; ancho: number; alto: number }
  | { tipo: "pliego"; izq: number; der: number; ancho: number; alto: number }
  | { tipo: "media"; pagina: number; lado: "left" | "right"; ancho: number; alto: number }
  | { tipo: "unica"; pagina: number; ancho: number; alto: number };

function areaVars(a: Area): React.CSSProperties {
  return { "--sib-area-x": `${a.x}%`, "--sib-area-y": `${a.y}%`, "--sib-area-width": `${a.width}%`, "--sib-area-height": `${a.height}%` } as React.CSSProperties;
}

/** Una página escrita dentro de su área de contenido. */
function Pagina({ doc, p, n, area, modo, lado }: { doc: DocCodex; p: PaginaCodex | undefined; n: number; area: Area; modo: "libro" | "unica"; lado?: "left" | "right" }) {
  // Al máster le llega la página con los secretos (html_master); al jugador, nunca.
  const html = useMemo(() => (p ? limpiarHtml(p.html_master ?? p.html, doc) : ""), [p, doc]);
  const estilo = { ...areaVars(area), ...(lado ? { left: lado === "left" ? 0 : "50%" } : {}) };
  if (!p) return <article className={`sib-reader-page sib-reader-page--blank codex-pagina-${modo}`} style={estilo} aria-hidden="true" />;
  return (
    <article className={`sib-reader-page codex-pagina-${modo}`} style={estilo} data-show-title={p.mostrar_titulo}>
      {p.mostrar_titulo && <h2>{p.nombre || `Página ${n + 1}`}</h2>}
      <div className="sib-reader-content" dangerouslySetInnerHTML={{ __html: html }} />
      <small>{n + 1}</small>
    </article>
  );
}

/** La lámina entera a su tamaño lógico (la escala el escenario). */
function Lamina({ doc, vista }: { doc: DocCodex; vista: Vista }) {
  const plantilla = urlDe(doc, doc.plantilla);
  if (vista.tipo === "portada" || vista.tipo === "contraportada") {
    const url = urlDe(doc, vista.ruta);
    return (
      <div className="codex-portada" style={{ width: vista.ancho, height: vista.alto }}>
        {url ? <img src={url} alt={doc.titulo} draggable={false} /> : (
          <div className="codex-portada-vacia"><span>✦</span><strong>{doc.titulo}</strong></div>
        )}
      </div>
    );
  }
  if (vista.tipo === "pliego") {
    return (
      <div className={`codex-lamina-libro ${plantilla ? "" : "sin-plantilla"}`} style={{ width: vista.ancho, height: vista.alto }}>
        {plantilla && <img className="codex-plantilla" src={plantilla} alt="" draggable={false} />}
        <Pagina doc={doc} p={doc.paginas[vista.izq]} n={vista.izq} area={areaLibro(doc, "left")} modo="libro" lado="left" />
        <Pagina doc={doc} p={doc.paginas[vista.der]} n={vista.der} area={areaLibro(doc, "right")} modo="libro" lado="right" />
      </div>
    );
  }
  if (vista.tipo === "media") {
    // Media plantilla de libro: la mitad izquierda o derecha del pliego.
    return (
      <div className={`codex-lamina-media ${plantilla ? "" : "sin-plantilla"}`} style={{ width: vista.ancho, height: vista.alto }}>
        {plantilla && <img className="codex-plantilla" src={plantilla} alt="" draggable={false} style={{ width: "200%", left: vista.lado === "left" ? 0 : "-100%" }} />}
        <Pagina doc={doc} p={doc.paginas[vista.pagina]} n={vista.pagina} area={areaLibro(doc, vista.lado)} modo="libro" />
      </div>
    );
  }
  if (vista.tipo !== "unica") return null;
  return (
    <div className={`codex-lamina-unica ${plantilla ? "" : "sin-plantilla"}`} style={{ width: vista.ancho, height: vista.alto }}>
      {plantilla && <img className="codex-plantilla" src={plantilla} alt="" draggable={false} />}
      <Pagina doc={doc} p={doc.paginas[vista.pagina]} n={vista.pagina} area={areaUnica(doc)} modo="unica" />
    </div>
  );
}

/** Escenario: encaja la lámina, la amplía (60–200 %, botones y rueda) y deja arrastrarla si sobresale. */
function Escenario({ ancho, alto, zoom, setZoom, children }: { ancho: number; alto: number; zoom: number; setZoom: (f: (z: number) => number) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [caja, setCaja] = useState({ w: 800, h: 600 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCaja({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    // La rueda amplía (sin que la página haga scroll).
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z + (e.deltaY < 0 ? ZOOM_PASO : -ZOOM_PASO))));
    };
    el.addEventListener("wheel", rueda, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener("wheel", rueda); };
  }, [setZoom]);

  // Arrastrar con el ratón cuando sobresale (el dedo ya desplaza solo).
  const arrastre = useRef<{ id: number; x: number; y: number; l: number; t: number } | null>(null);
  const abajo = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || e.button !== 0) return;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
    if ((e.target as HTMLElement).closest("video, button, input")) return;
    arrastre.current = { id: e.pointerId, x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
    el.setPointerCapture(e.pointerId);
    el.classList.add("arrastrando");
  };
  const mover = (e: React.PointerEvent) => {
    const a = arrastre.current, el = ref.current;
    if (!a || !el || a.id !== e.pointerId) return;
    el.scrollLeft = a.l - (e.clientX - a.x);
    el.scrollTop = a.t - (e.clientY - a.y);
  };
  const soltar = () => { arrastre.current = null; ref.current?.classList.remove("arrastrando"); };

  const encaje = Math.min((caja.w - 24) / ancho, (caja.h - 24) / alto);
  const escala = Math.max(0.01, encaje * zoom / 100);
  const sobresale = ancho * escala > caja.w || alto * escala > caja.h;
  return (
    <div ref={ref} className={`codex-escenario ${sobresale ? "se-arrastra" : ""}`} onPointerDown={abajo} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}>
      <div className="codex-marco" style={{ width: ancho * escala, height: alto * escala }}>
        <div className="codex-escalado" style={{ width: ancho, height: alto, transform: `scale(${escala})` }}>{children}</div>
      </div>
    </div>
  );
}

/* Lectura compartida, el anfitrión: invita a jugadores de la campaña; mientras dure, cada cambio de
   página (y una señal cada 30 s) va al servidor. Al cerrar el lector, la lectura termina. */
function Compartir({ jugadorId, docId, indice, pliego }: { jugadorId: string | null; docId: string; indice: number; pliego: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [lectura, setLectura] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [error, setError] = useState("");
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: abierto });
  const estado = useQuery({ queryKey: ["lectura", lectura], queryFn: () => verLectura(jugadorId, lectura!), enabled: !!lectura, refetchInterval: 5000 });
  const pos = useRef({ indice, pliego });
  pos.current = { indice, pliego };
  useEffect(() => { if (lectura) moverLectura(jugadorId, lectura, indice, pliego).catch(() => {}); }, [jugadorId, lectura, indice, pliego]);
  useEffect(() => {
    if (!lectura) return;
    const t = setInterval(() => moverLectura(jugadorId, lectura, pos.current.indice, pos.current.pliego).catch(() => {}), 30_000);
    return () => { clearInterval(t); cerrarLectura(jugadorId, lectura).catch(() => {}); };
  }, [jugadorId, lectura]);

  const invitar = async () => {
    setError("");
    try {
      setLectura(await abrirLectura(jugadorId, docId, marcados));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const posibles = (jugadores.data ?? []).filter((j) => j.activo && !j.pnj && j.id !== jugadorId);
  const unidos = estado.data?.invitados.filter((x) => x.unido).length ?? 0;
  return (
    <div className="codex-compartir-caja">
      <button type="button" className={`codex-boton ${lectura ? "activo" : ""}`} onClick={() => setAbierto((v) => !v)} title="Lectura compartida">
        <i className="fas fa-users" />{lectura && <small>{unidos}/{estado.data?.invitados.length ?? "…"}</small>}
      </button>
      {abierto && (
        <div className="codex-compartir">
          {!lectura ? (
            <>
              <h3>Compartir la lectura</h3>
              <p className="codex-nota">Los que invites siguen tus páginas mientras la tengas abierta. Les llega un aviso.</p>
              {posibles.map((j) => (
                <label key={j.id} className="codex-casilla">
                  <input type="checkbox" checked={marcados.includes(j.id)} onChange={(e) => setMarcados((m) => (e.target.checked ? [...m, j.id] : m.filter((x) => x !== j.id)))} />
                  {nombrePj(j)}
                </label>
              ))}
              {jugadores.isLoading && <p className="codex-nota">Cargando…</p>}
              {error && <p className="codex-nota codex-error">{error}</p>}
              <button type="button" className="codex-boton" disabled={!marcados.length} onClick={invitar}><i className="fas fa-paper-plane" /> Invitar</button>
            </>
          ) : (
            <>
              <h3>Leyendo juntos</h3>
              {estado.data?.invitados.map((x) => (
                <p key={x.id} className="codex-casilla">{x.unido ? <i className="fas fa-eye" /> : <i className="fas fa-hourglass-half" />} {x.nombre} <small className="codex-nota">{x.unido ? "sigue tus páginas" : "invitado"}</small></p>
              ))}
              <button type="button" className="codex-boton" onClick={() => { setLectura(null); setMarcados([]); }}><i className="fas fa-stop" /> Terminar la lectura</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** seguir: la lectura compartida de otro (sus páginas; la navegación no es mía). compartir: puedo invitar (jugadorId null = el máster). */
export function Lector({ doc, onCerrar, cerrarTexto = "Cerrar", info, seguir, compartir }: {
  doc: DocCodex; onCerrar: () => void; cerrarTexto?: string; info?: ReactNode;
  seguir?: { indice: number; pliego: boolean; anfitrion: string }; compartir?: { jugadorId: string | null };
}) {
  const libro = doc.categoria === "book";
  const n = doc.paginas.length;
  const hayContra = libro && !!doc.contraportada;
  // -1 portada; 0…n-1 páginas; n contraportada.
  const [indice, setIndice] = useState(-1);
  const [pliego, setPliego] = useState(() => libro && window.innerWidth >= 700);
  // Siguiendo a otro: su página y su modo.
  useEffect(() => {
    if (!seguir) return;
    setIndice(seguir.indice);
    setPliego(seguir.pliego);
  }, [seguir?.indice, seguir?.pliego]); // eslint-disable-line react-hooks/exhaustive-deps
  const [zoom, setZoomEstado] = useState(100);
  const setZoom = useCallback((f: (z: number) => number) => setZoomEstado(f), []);
  const [lateral, setLateral] = useState(() => window.innerWidth >= 1000);
  const [pestana, setPestana] = useState<"contenido" | "marcadores">("contenido");
  const [busca, setBusca] = useState("");
  const [marcas, setMarcas] = useState<Marcador[]>(() => marcadores(doc.id));

  const verPliego = libro && pliego;
  const inicio = (i: number) => (i < 0 || i >= n ? i : verPliego ? inicioPliego(i) : i);
  const actual = inicio(indice);
  const ultimo = hayContra ? n : verPliego ? inicioPliego(Math.max(0, n - 1)) : n - 1;
  const sigo = !!seguir;
  const ir = useCallback((i: number) => { if (!sigo) setIndice(Math.max(-1, Math.min(i, hayContra ? n : Math.max(0, n - 1)))); }, [hayContra, n, sigo]);
  const siguiente = () => {
    if (actual === -1) return ir(0);
    const paso = verPliego ? (actual === 0 ? 1 : 2) : 1;
    const destino = actual + paso;
    ir(destino >= n ? (hayContra ? n : actual) : destino);
  };
  const anterior = () => {
    if (actual === -1) return;
    if (actual === n) return ir(verPliego ? inicioPliego(n - 1) : n - 1);
    if (actual === 0) return ir(-1);
    ir(verPliego ? Math.max(0, actual - 2) : actual - 1);
  };

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") siguiente();
      if (e.key === "ArrowLeft" || e.key === "PageUp") anterior();
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  // La vista que toca y su tamaño lógico.
  const vista: Vista = useMemo(() => {
    if (actual === -1 || actual === n) {
      const ruta = actual === -1 ? doc.portada : doc.contraportada;
      const r = proporcion(doc, ruta, 0.68);
      return { tipo: actual === -1 ? "portada" : "contraportada", ruta, ancho: 760, alto: 760 / r };
    }
    if (libro) {
      const r = proporcion(doc, doc.plantilla, 1.6);
      if (verPliego) return actual === 0 ? { tipo: "pliego", izq: -1, der: 0, ancho: 1200, alto: 1200 / r } : { tipo: "pliego", izq: actual, der: actual + 1, ancho: 1200, alto: 1200 / r };
      // Una página de libro: media plantilla (la página 1 cae a la derecha, como en el pliego).
      return { tipo: "media", pagina: actual, lado: actual % 2 === 0 ? "right" : "left", ancho: 600, alto: 1200 / r };
    }
    return { tipo: "unica", pagina: actual, ancho: 900, alto: 900 / proporcion(doc, doc.plantilla, 0.72) };
  }, [actual, n, doc, libro, verPliego]);

  const apertura = categoria(doc.categoria).apertura;
  const rango = actual === -1 ? apertura : actual === n ? "Contraportada"
    : vista.tipo === "pliego" ? (actual === 0 ? `Página 1 de ${n}` : `Páginas ${actual + 1}–${Math.min(actual + 2, n)} de ${n}`)
    : `Página ${actual + 1} de ${n}`;

  const etiquetaDe = (i: number) => (i === -1 ? apertura : i === n ? "Contraportada" : doc.paginas[i]?.nombre || `Página ${i + 1}`);
  const marcado = marcas.some((m) => m.indice === actual);
  const alternarMarca = () => {
    const nuevas = marcado ? marcas.filter((m) => m.indice !== actual) : [...marcas, { indice: actual, etiqueta: etiquetaDe(actual) }].sort((a, b) => a.indice - b.indice);
    setMarcas(nuevas);
    ponerMarcadores(doc.id, nuevas);
  };
  const q = busca.trim().toLocaleLowerCase("es");
  const coincide = (p: PaginaCodex) => !q || `${p.nombre} ${textoDe(p.html)}`.toLocaleLowerCase("es").includes(q);
  const visible = (i: number) => (vista.tipo === "pliego" ? i === vista.izq || i === vista.der : i === actual);
  const irYCerrar = (i: number) => { ir(i); if (window.innerWidth < 1000) setLateral(false); };

  return (
    <div className="codex-lector" role="dialog" aria-label={doc.titulo}>
      <header className="codex-barra">
        <button type="button" className="codex-boton" onClick={onCerrar} title={cerrarTexto}><i className="fas fa-arrow-left" /> <span className="solo-ancho">{cerrarTexto}</span></button>
        <button type="button" className={`codex-boton ${lateral ? "activo" : ""}`} onClick={() => setLateral((v) => !v)} title="Contenido y marcadores"><i className="fas fa-list" /></button>
        <h1 className="codex-titulo">{doc.titulo}</h1>
        {seguir && <span className="codex-siguiendo" title="Lectura compartida: pasa las páginas quien la abrió"><i className="fas fa-users" /> <span className="solo-ancho">Sigues a </span>{seguir.anfitrion}</span>}
        <div className="codex-grupo">
          <button type="button" className="codex-boton" onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_PASO))} disabled={zoom <= ZOOM_MIN} title="Alejar"><i className="fas fa-search-minus" /></button>
          <button type="button" className="codex-boton codex-zoom" onClick={() => setZoom(() => 100)} title="Tamaño ajustado">{zoom}%</button>
          <button type="button" className="codex-boton" onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_PASO))} disabled={zoom >= ZOOM_MAX} title="Acercar"><i className="fas fa-search-plus" /></button>
        </div>
        {libro && (
          <button type="button" className={`codex-boton ${pliego ? "activo" : ""}`} onClick={() => setPliego((v) => !v)} disabled={sigo} title={pliego ? "Ver una página" : "Ver el libro abierto"}>
            <i className={`fas ${pliego ? "fa-book-open" : "fa-file"}`} />
          </button>
        )}
        <button type="button" className={`codex-boton ${marcado ? "activo" : ""}`} onClick={alternarMarca} title={marcado ? "Quitar marcador" : "Añadir marcador"}><i className="fas fa-bookmark" /></button>
        {compartir && !seguir && <Compartir jugadorId={compartir.jugadorId} docId={doc.id} indice={actual} pliego={verPliego} />}
      </header>

      <div className="codex-cuerpo">
        {lateral && (
          <aside className="codex-lateral">
            <div className="codex-pestanas">
              <button type="button" className={pestana === "contenido" ? "activo" : ""} onClick={() => setPestana("contenido")}>Contenido</button>
              <button type="button" className={pestana === "marcadores" ? "activo" : ""} onClick={() => setPestana("marcadores")}>Marcadores</button>
            </div>
            {pestana === "contenido" ? (
              <>
                <input className="codex-busca" type="search" placeholder="Buscar en el documento" value={busca} onChange={(e) => setBusca(e.target.value)} />
                <div className="codex-indice">
                  <button type="button" className={actual === -1 ? "actual" : ""} onClick={() => irYCerrar(-1)}><i className="fas fa-book" /> {apertura}</button>
                  {doc.paginas.map((p, i) => coincide(p) && (
                    <button type="button" key={p.id} className={actual >= 0 && actual < n && visible(i) ? "actual" : ""} onClick={() => irYCerrar(i)}>
                      <span className="codex-num">{i + 1}</span>
                      <span><b>{p.nombre || `Página ${i + 1}`}</b>{q && <small>{textoDe(p.html).slice(0, 85)}</small>}</span>
                    </button>
                  ))}
                  {hayContra && <button type="button" className={actual === n ? "actual" : ""} onClick={() => irYCerrar(n)}><i className="fas fa-book" /> Contraportada</button>}
                </div>
              </>
            ) : (
              <div className="codex-indice">
                {marcas.length ? marcas.map((m) => (
                  <button type="button" key={m.indice} onClick={() => irYCerrar(m.indice)}><i className="fas fa-bookmark" /> {m.etiqueta}</button>
                )) : <p className="codex-vacio">Todavía no hay marcadores.</p>}
              </div>
            )}
            {info}
          </aside>
        )}

        <main className="codex-centro">
          <Escenario ancho={vista.ancho} alto={vista.alto} zoom={zoom} setZoom={setZoom}>
            <Lamina doc={doc} vista={vista} />
          </Escenario>
          <nav className="codex-navegacion" aria-label="Páginas">
            <fieldset className="codex-fieldset" disabled={sigo}>
            <button type="button" onClick={() => ir(-1)} disabled={actual === -1} title="Ir al inicio"><i className="fas fa-fast-backward" /></button>
            <button type="button" onClick={() => ir(actual === n ? n - 10 : Math.max(0, actual - 10))} disabled={actual === -1} title="Retroceder 10 páginas"><small>10</small><i className="fas fa-chevron-left" /></button>
            <button type="button" onClick={anterior} disabled={actual === -1} title="Anterior"><i className="fas fa-chevron-left" /></button>
            <span className="codex-rango">{rango}</span>
            <button type="button" onClick={siguiente} disabled={actual === ultimo || n === 0} title="Siguiente"><i className="fas fa-chevron-right" /></button>
            <button type="button" onClick={() => ir(Math.min(n - 1, Math.max(0, actual) + 10))} disabled={actual >= n - 1} title="Avanzar 10 páginas"><i className="fas fa-chevron-right" /><small>10</small></button>
            <button type="button" onClick={() => ir(ultimo)} disabled={actual === ultimo || n === 0} title="Ir al final"><i className="fas fa-fast-forward" /></button>
            </fieldset>
          </nav>
        </main>
      </div>
    </div>
  );
}

export default Lector;
