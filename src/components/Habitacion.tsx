import { useId, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { decorarEspacio, renombrarEspacio, type Espacio, type PiezaEspacio } from "../lib/api";
import { haceCuanto } from "../lib/formato";

/* Las habitaciones de «HDA · Espacios» (el módulo de Foundry del máster para
   las habitaciones de la sede). Las sube hermandad-sync tal como se ven en su
   visor: aquí se pintan igual, en un plano de 1920 × 1080 que se encoge al
   ancho de la página (fondo, muebles y piezas con su posición, giro, escala,
   esquinas, capa, tinte y desenfoque).

   Con permiso de decorar, el jugador cambia el mueble de cada posición (entre
   los que el máster deja: los básicos y los desbloqueados) y lo ve antes de
   guardar; si la administra, también el nombre. Se ve ya en la app y llega a
   Foundry por la cola. Las piezas con texto se leen tocándolas (permiso de
   inspeccionar). El cofre de la habitación va aparte, en «Cofres». */

const W = 1920;
const H = 1080;
type Punto = { x: number; y: number };

/** La perspectiva de una imagen con sus cuatro esquinas movidas (la misma cuenta que imageMatrix del visor). */
function perspectiva([a, b, c, d]: Punto[], ancho: number, alto: number): string {
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  return `matrix3d(${[
    b.x * (1 + g) - a.x, (b.y * (1 + g) - a.y) * alto / ancho, 0, g / ancho,
    (d.x * (1 + h) - a.x) * ancho / alto, d.y * (1 + h) - a.y, 0, h / alto,
    0, 0, 1, 0,
    a.x * ancho, a.y * alto, 0, 1,
  ].join(",")})`;
}

/** Tinte: la imagen en gris, multiplicada por el color. */
function tinte(hex: string): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return [...c.flatMap((v) => [0.2126 * v, 0.7152 * v, 0.0722 * v, 0, 0]), 0, 0, 0, 1, 0].join(" ");
}

function Dibujo({ p, url, titulo, onTocar }: { p: PiezaEspacio; url: string; titulo?: string; onTocar?: () => void }) {
  const img = useRef<HTMLImageElement>(null);
  const [forma, setForma] = useState<string>();
  const filtro = `tinte-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  // Las esquinas, con el tamaño que tiene la imagen ya cargada (en el plano, sin la escala de la página).
  const medir = () => {
    const i = img.current;
    setForma(p.esquinas && i?.offsetWidth && i.offsetHeight ? perspectiva(p.esquinas, i.offsetWidth, i.offsetHeight) : undefined);
  };
  useLayoutEffect(medir, [p.esquinas, url]);
  const filtros = [p.tinte && `url(#${filtro})`, p.desenfoque && `blur(${p.desenfoque}px)`].filter(Boolean).join(" ");
  const estilo = {
    left: p.x, top: p.y, width: p.w,
    transform: `translate(-50%, -100%) rotate(${p.giro}deg) scale(${p.espejo ? -p.escala : p.escala}, ${p.escala})`,
  };
  const imagen = (
    <img ref={img} src={url} alt="" draggable={false} onLoad={medir}
      style={{ opacity: p.opacidad, filter: filtros || undefined, transform: forma }} />
  );
  return (
    <>
      {p.tinte && (
        <svg className="sala-filtro" width="0" height="0" aria-hidden="true">
          <filter id={filtro} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={tinte(p.tinte)} /></filter>
        </svg>
      )}
      {onTocar ? (
        <button type="button" className="sala-pieza tocable" style={estilo} onClick={onTocar} aria-label={`Inspeccionar ${titulo ?? ""}`} title={titulo}>
          {imagen}
        </button>
      ) : (
        <div className="sala-pieza" style={estilo}>{imagen}</div>
      )}
    </>
  );
}

/** La sala pintada como en el visor. `elegidos`: los muebles que se están probando ({posición: modelo}). */
export function Sala({ e, elegidos = {}, onPieza }: { e: Espacio; elegidos?: Record<string, string>; onPieza?: (id: string) => void }) {
  const caja = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ajustar = () => setK(el.clientWidth / W);
    ajustar();
    const ro = new ResizeObserver(ajustar);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const url = (ruta: string) => e.recursos[ruta] ?? (/^https:\/\//i.test(ruta) ? ruta : undefined);

  // Como el visor: los muebles por posiciones, luego las piezas, y todo por capa (a igual capa, en ese orden).
  const dibujos: { p: PiezaEspacio; clave: string; pieza?: { id: string; nombre: string } }[] = [];
  for (const pos of e.datos.posiciones) {
    const modelo = elegidos[pos.id] ?? pos.actual;
    const op = pos.opciones.find((o) => o.id === modelo);
    op?.piezas.forEach((p, i) => dibujos.push({ p, clave: `${pos.id}·${modelo}·${i}` }));
  }
  for (const x of e.datos.expuestas) dibujos.push({ p: x, clave: `pieza·${x.id}`, pieza: x });
  const orden = dibujos.map((d, i) => ({ ...d, i })).sort((a, b) => (a.p.capa ?? 0) - (b.p.capa ?? 0) || a.i - b.i);
  const fondo = e.datos.fondo;
  const fondoUrl = url(fondo.imagen);
  const faltan = orden.filter((d) => !url(d.p.imagen)).length + (fondo.imagen && !fondoUrl ? 1 : 0);

  return (
    <>
      <div className="sala" ref={caja}>
        <div className="sala-plano" style={{ transform: `scale(${k})` }}>
          {fondoUrl && (
            <div className="sala-fondo" style={{ left: fondo.x, top: fondo.y }}>
              <img src={fondoUrl} alt="" draggable={false} style={{ transform: fondo.esquinas ? perspectiva(fondo.esquinas, W, H) : undefined }} />
            </div>
          )}
          {orden.map((d) => {
            const u = url(d.p.imagen);
            if (!u) return null;
            const tocable = d.pieza && onPieza && e.textos[d.pieza.id] ? () => onPieza(d.pieza!.id) : undefined;
            return <Dibujo key={d.clave} p={d.p} url={u} titulo={d.pieza?.nombre} onTocar={tocable} />;
          })}
        </div>
      </div>
      {faltan > 0 && <p className="nota">Faltan {faltan === 1 ? "una imagen" : `${faltan} imágenes`}: las sube Foundry cuando el máster lo abre.</p>}
    </>
  );
}

/** Una habitación: la sala, y decorar, leer las piezas y cambiar el nombre según los permisos.
    `plegada`: en una tarjeta cerrada (las que solo puede visitar); no carga nada hasta que se abre. */
export function HabitacionVista({ e, jugadorId, plegada = false }: { e: Espacio; jugadorId: string; plegada?: boolean }) {
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState(!plegada);
  const [decorando, setDecorando] = useState(false);
  const [borrador, setBorrador] = useState<Record<string, string>>({});
  const [leyendo, setLeyendo] = useState<string | null>(null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [grande, setGrande] = useState(false);
  const p = e.permisos;
  const recargar = () => qc.invalidateQueries({ queryKey: ["espacios", jugadorId] });

  const cambios = Object.fromEntries(Object.entries(borrador).filter(([pos, m]) => e.datos.posiciones.find((x) => x.id === pos)?.actual !== m));
  const guardar = useMutation({
    mutationFn: () => decorarEspacio(jugadorId, e.id, cambios),
    onSuccess: async () => { await recargar(); setBorrador({}); setDecorando(false); },
  });
  const renombrar = useMutation({
    mutationFn: (n: string) => renombrarEspacio(jugadorId, e.id, n),
    onSuccess: async () => { await recargar(); setNombre(null); },
  });
  const pieza = leyendo ? e.datos.expuestas.find((x) => x.id === leyendo) : null;
  const elegir = (pos: string, modelo: string) => setBorrador((b) => ({ ...b, [pos]: modelo }));
  /** El anterior o el siguiente de la lista (Vacío incluido), para ir probando. */
  const pasar = (pos: Espacio["datos"]["posiciones"][number], paso: number) => {
    const ids = ["empty", ...pos.opciones.map((o) => o.id)];
    const i = ids.indexOf(borrador[pos.id] ?? pos.actual);
    elegir(pos.id, ids[(i + paso + ids.length) % ids.length]);
  };
  const titulo = <h2>🚪 {e.nombre}</h2>;
  const sub = (
    <p className="tenue cofre-sub">
      {[e.categoria, e.titular].filter(Boolean).join(" · ") || "Habitación"}
      {!p.propia && " · puedes visitarla"} · vista en Foundry {haceCuanto(e.visto_at)}
    </p>
  );
  const sala = <Sala e={e} elegidos={decorando ? borrador : {}} onPieza={p.inspect && !decorando ? setLeyendo : undefined} />;

  const cuerpo = abierta && (
    <>
      {grande ? <div className="sala-hueco" /> : sala}
      {grande && (
        <div className="sala-grande" role="dialog" aria-label={e.nombre} onClick={() => setGrande(false)}>
          <div onClick={(ev) => ev.stopPropagation()}>{sala}</div>
          <button type="button" className="boton chico claro" onClick={() => setGrande(false)}>Cerrar</button>
        </div>
      )}

      {pieza && (
        <div className="sala-texto">
          <div className="fila"><b>{pieza.nombre}</b><button type="button" className="boton chico secundario" onClick={() => setLeyendo(null)}>Cerrar</button></div>
          <p>{e.textos[pieza.id]}</p>
        </div>
      )}
      {p.inspect && !decorando && !pieza && e.datos.expuestas.some((x) => e.textos[x.id]) && <p className="nota">Toca una pieza para inspeccionarla.</p>}
      {e.pendiente && <p className="nota">Tus cambios ya están aquí; en Foundry se verán cuando el máster lo abra.</p>}

      {decorando ? (
        <div className="sala-decorar">
          {e.datos.posiciones.map((pos) => {
            const valor = borrador[pos.id] ?? pos.actual;
            return (
              <label key={pos.id} className={valor !== pos.actual ? "cambiada" : undefined}>
                <span>{pos.nombre}</span>
                <span className="sala-eleccion">
                  <button type="button" className="boton chico secundario" aria-label={`${pos.nombre}: el anterior`} onClick={() => pasar(pos, -1)}>‹</button>
                  <select className="campo" value={valor} onChange={(ev) => elegir(pos.id, ev.target.value)}>
                    <option value="empty">Vacío</option>
                    {pos.opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
                  </select>
                  <button type="button" className="boton chico secundario" aria-label={`${pos.nombre}: el siguiente`} onClick={() => pasar(pos, 1)}>›</button>
                </span>
              </label>
            );
          })}
          <div className="fila">
            <button type="button" className="boton" disabled={!Object.keys(cambios).length || guardar.isPending} onClick={() => guardar.mutate()}>
              {guardar.isPending ? "Guardando…" : "Guardar"}
            </button>
            <button type="button" className="boton secundario" onClick={() => { setBorrador({}); setDecorando(false); guardar.reset(); }}>Cancelar</button>
          </div>
          {guardar.error && <p className="error">{guardar.error.message}</p>}
        </div>
      ) : (
        <div className="fila acciones-pie sala-acciones">
          <button type="button" className="boton chico secundario" onClick={() => setGrande(true)}>Ampliar</button>
          {p.decorate && <button type="button" className="boton chico" onClick={() => { setLeyendo(null); setNombre(null); setDecorando(true); }}>Decorar</button>}
          {p.admin && nombre === null && <button type="button" className="boton chico secundario" onClick={() => setNombre(e.nombre)}>Cambiar el nombre</button>}
        </div>
      )}
      {nombre !== null && !decorando && (
        <form className="sala-nombre" onSubmit={(ev) => { ev.preventDefault(); renombrar.mutate(nombre); }}>
          <input className="campo nombre" value={nombre} maxLength={80} onChange={(ev) => setNombre(ev.target.value)} aria-label="Nombre de la habitación" autoFocus />
          <div className="fila">
            <button type="submit" className="boton chico" disabled={!nombre.trim() || nombre.trim() === e.nombre || renombrar.isPending}>Guardar</button>
            <button type="button" className="boton chico secundario" onClick={() => { setNombre(null); renombrar.reset(); }}>Cancelar</button>
          </div>
          {renombrar.error && <p className="error">{renombrar.error.message}</p>}
        </form>
      )}
    </>
  );

  if (plegada) {
    return (
      <details className="pagina plegable habitacion" onToggle={(ev) => setAbierta(ev.currentTarget.open)}>
        <summary>{titulo}<span className="tenue">puedes visitarla</span></summary>
        {sub}
        {cuerpo}
      </details>
    );
  }
  return (
    <section className="pagina habitacion">
      {titulo}
      {sub}
      {cuerpo}
    </section>
  );
}

/** Las habitaciones del jugador: las suyas (o las que decora o administra), abiertas; las que solo visita, plegadas. */
export default function Habitaciones({ espacios, jugadorId }: { espacios: Espacio[]; jugadorId: string }) {
  const suya = (e: Espacio) => !!(e.permisos.propia || e.permisos.decorate || e.permisos.admin);
  return (
    <>
      {espacios.filter(suya).map((e) => <HabitacionVista key={e.id} e={e} jugadorId={jugadorId} />)}
      {espacios.filter((e) => !suya(e)).map((e) => <HabitacionVista key={e.id} e={e} jugadorId={jugadorId} plegada />)}
    </>
  );
}
