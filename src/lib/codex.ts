/* =============================================================================
   Codex HDA en la app: los documentos (libros, cartas, pergaminos, mapas y
   notas) que el módulo de Foundry copia aquí. Foundry manda; la app los lee.

   · El jugador: get_mis_codex (lo que puede leer) y get_codex (uno entero).
   · El máster: las tablas (RLS) y get_codex_master.
   · limpiarHtml(): el HTML de las páginas viene de Foundry; antes de pintarlo
     se sanea (lista blanca de etiquetas, atributos y estilos) y se cambian las
     rutas de Foundry por las URL de las imágenes subidas.
   ============================================================================= */
import { supabase } from "./supabase";
import { CAMPANA } from "./campana";

export type Categoria = "book" | "letter" | "scroll" | "map" | "note";
export const CATEGORIAS: { clave: Categoria; nombre: string; uno: string; apertura: string }[] = [
  { clave: "book", nombre: "Libros", uno: "Libro", apertura: "Portada" },
  { clave: "letter", nombre: "Cartas", uno: "Carta", apertura: "Sobre" },
  { clave: "scroll", nombre: "Pergaminos", uno: "Pergamino", apertura: "Rollo" },
  { clave: "map", nombre: "Planos y mapas", uno: "Mapa", apertura: "Mapa doblado" },
  { clave: "note", nombre: "Notas", uno: "Nota", apertura: "Cubierta" },
];
export const categoria = (c: string) => CATEGORIAS.find((x) => x.clave === c) ?? CATEGORIAS[4];

export type Area = { x: number; y: number; width: number; height: number };
/** html_master: la página con los secretos de Foundry (solo llega al máster). */
export type PaginaCodex = { id: string; nombre: string; tipo: string; mostrar_titulo: boolean; fondo?: string; html: string; html_master?: string };
export type Recurso = { url: string; ancho: number | null; alto: number | null };
export type DocCodex = {
  id: string; titulo: string; categoria: Categoria; carpeta: string[]; resumen: string | null; propietario: string | null;
  etiquetas: string[]; portada: string | null; escena: string | null; contraportada: string | null; plantilla: string | null;
  area: Partial<Area> | null; areas_libro: { left?: Partial<Area>; right?: Partial<Area> } | null;
  paginas: PaginaCodex[]; recursos: Record<string, Recurso>;
};
/** Lo que sale en el catálogo del jugador. */
export type FichaCodex = {
  id: string; titulo: string; categoria: Categoria; resumen: string | null; propietario: string | null; etiquetas: string[];
  paginas: number; portada: string | null; escena: string | null; objeto: string | null;
  /** Los objetos de su petate que son este documento. */
  inventario: number[];
};
/** Una fila del catálogo del máster. */
export type FilaCodex = Omit<DocCodex, "recursos" | "paginas"> & {
  paginas: PaginaCodex[]; solo_inventario: boolean; lectores_foundry: string[]; foundry_at: string;
};

function ok<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

/* --------------------------------------------------------------- jugador -- */

export async function misCodex(jugadorId: string): Promise<FichaCodex[]> {
  return ok(await supabase.rpc("get_mis_codex", { p_jugador: jugadorId })) ?? [];
}
export async function codexJugador(jugadorId: string, id: string): Promise<DocCodex> {
  return ok(await supabase.rpc("get_codex", { p_jugador: jugadorId, p_id: id }));
}

/* ---------------------------------------------------------------- máster -- */

export async function catalogoCodex(): Promise<{ docs: FilaCodex[]; recursos: Record<string, string> }> {
  const [docs, recursos] = await Promise.all([
    supabase.from("codex_documentos").select("*").eq("campana_id", CAMPANA).order("titulo"),
    supabase.from("codex_recursos").select("ruta, url").eq("campana_id", CAMPANA),
  ]);
  return {
    docs: ok(docs) as FilaCodex[],
    recursos: Object.fromEntries((ok(recursos) as { ruta: string; url: string }[]).map((r) => [r.ruta, r.url])),
  };
}
export async function codexMaster(id: string): Promise<DocCodex> {
  return ok(await supabase.rpc("get_codex_master", { p_id: id }));
}
/** Quién puede leer cada documento por decisión del máster en la app. */
export async function lectoresCodex(): Promise<{ documento_id: string; jugador_id: string }[]> {
  return ok(await supabase.from("codex_lectores").select("documento_id, jugador_id")) ?? [];
}
export async function ponerLectorCodex(documentoId: string, jugadorId: string, si: boolean): Promise<void> {
  if (si) ok(await supabase.from("codex_lectores").upsert({ documento_id: documentoId, jugador_id: jugadorId }));
  else ok(await supabase.from("codex_lectores").delete().eq("documento_id", documentoId).eq("jugador_id", jugadorId));
}
/** Quién lleva en el petate el objeto de cada documento. */
export async function enPetates(): Promise<{ codex_id: string; jugador_id: string; item: string }[]> {
  return (ok(await supabase.from("inventario").select("codex_id, jugador_id, item").not("codex_id", "is", null).eq("visible", true)) ?? []) as { codex_id: string; jugador_id: string; item: string }[];
}

/* ------------------------------------------------------------ geometría -- */

const AREA_UNICA: Record<string, Area> = {
  letter: { x: 30, y: 8, width: 40, height: 84 }, scroll: { x: 15, y: 12, width: 70, height: 76 },
  map: { x: 8, y: 8, width: 84, height: 84 }, note: { x: 10, y: 10, width: 80, height: 80 },
};
const AREA_LIBRO: Area = { x: 10, y: 13, width: 80, height: 72 };

/** El área de contenido (en %), como la normaliza el Codex. */
function normalizar(a: Partial<Area> | null | undefined, defecto: Area, minimo: number): Area {
  const v = { ...defecto, ...(a ?? {}) };
  const width = Math.max(minimo, Math.min(100, Number(v.width) || defecto.width));
  const height = Math.max(minimo, Math.min(100, Number(v.height) || defecto.height));
  return {
    width, height,
    x: Math.max(0, Math.min(100 - width, Number(v.x) || 0)),
    y: Math.max(0, Math.min(100 - height, Number(v.y) || 0)),
  };
}
export const areaUnica = (d: Pick<DocCodex, "categoria" | "area">) => normalizar(d.area, AREA_UNICA[d.categoria] ?? AREA_UNICA.note, 5);
export const areaLibro = (d: Pick<DocCodex, "areas_libro">, lado: "left" | "right") => normalizar(d.areas_libro?.[lado], AREA_LIBRO, 20);

/** Proporción (ancho / alto) de una imagen subida; `defecto` si no se sabe. */
export function proporcion(d: Pick<DocCodex, "recursos">, ruta: string | null, defecto: number): number {
  const r = ruta ? d.recursos[ruta] : undefined;
  return r?.ancho && r?.alto ? r.ancho / r.alto : defecto;
}

/** La URL de una ruta de Foundry (o la propia, si ya es externa https). */
export function urlDe(d: Pick<DocCodex, "recursos">, ruta: string | null | undefined): string | null {
  if (!ruta) return null;
  if (d.recursos[ruta]) return d.recursos[ruta].url;
  return /^https:\/\//i.test(ruta) ? ruta : null;
}

/* -------------------------------------------------------- saneado HTML -- */

const ETIQUETAS = new Set([
  "div", "p", "span", "br", "b", "strong", "i", "em", "u", "s", "strike", "del", "ins", "sub", "sup", "small", "mark",
  "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "hr", "pre", "code",
  "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "colgroup", "col",
  "img", "video", "source", "figure", "figcaption", "section", "article", "aside", "header", "footer", "font",
]);
// Lo que no se pinta pero cuyo contenido sí (los enlaces de Foundry no llevan a ningún sitio aquí).
const DESENVOLVER = new Set(["a", "label", "nav", "main"]);
const ATRIBUTOS = new Set(["class", "style", "src", "alt", "title", "colspan", "rowspan", "width", "height", "align", "color", "face", "size", "loop", "muted", "autoplay", "controls", "playsinline", "poster", "type"]);
const ESTILOS = /^(font(-[a-z]+)?|line-height|letter-spacing|word-spacing|text-[a-z-]+|color|background-color|opacity|margin(-[a-z]+)?|padding(-[a-z]+)?|border(-[a-z-]+)?|position|left|top|right|bottom|width|height|min-width|min-height|max-width|max-height|object-fit|object-position|z-index|display|vertical-align|white-space|float|clear|list-style(-[a-z]+)?|transform|transform-origin|box-shadow|border-radius|aspect-ratio|overflow)$/;

function limpiarEstilo(estilo: string): string {
  return estilo.split(";").map((d) => d.trim()).filter(Boolean).filter((d) => {
    const i = d.indexOf(":");
    if (i < 1) return false;
    const prop = d.slice(0, i).trim().toLowerCase();
    const valor = d.slice(i + 1).toLowerCase();
    return ESTILOS.test(prop) && !/url\s*\(|expression|javascript:|@import/.test(valor);
  }).join("; ");
}

/** Lo que hace applyEditorLayerLayout del Codex con una capa colocada (data-sib-*). */
function colocar(el: HTMLElement) {
  const d = el.dataset;
  if (d.sibPositioned === "true") {
    const width = Math.max(5, Math.min(100, Number(d.sibWidth ?? (el.tagName === "IMG" ? 55 : 90))));
    const x = Math.max(0, Math.min(100 - width, Number(d.sibX ?? 0)));
    const y = Math.max(0, Math.min(100, Number(d.sibY ?? 0)));
    el.style.position = "absolute";
    el.style.left = `${x}%`;
    el.style.top = `${y}%`;
    el.style.width = `${width}%`;
    if (d.sibHeight) el.style.height = `${Math.max(2, Number(d.sibHeight))}%`;
    el.style.maxWidth = "none";
    if (el.tagName === "IMG") { el.style.maxHeight = "none"; el.style.objectFit = "contain"; }
  }
  if (d.sibOpacity !== undefined) el.style.opacity = String(Number(d.sibOpacity) / 100);
}

/** HTML de una página del Codex → HTML seguro para pintar, con las imágenes ya en su URL. */
export function limpiarHtml(html: string, d: Pick<DocCodex, "recursos">): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const raiz = doc.body.firstElementChild as HTMLElement;
  const recorrer = (el: Element) => {
    for (const hijo of [...el.children]) {
      const tag = hijo.tagName.toLowerCase();
      if (DESENVOLVER.has(tag)) {
        recorrer(hijo);
        hijo.replaceWith(...hijo.childNodes);
        continue;
      }
      if (!ETIQUETAS.has(tag)) { hijo.remove(); continue; }
      for (const at of [...hijo.attributes]) {
        const n = at.name.toLowerCase();
        if (n.startsWith("data-sib-") || n.startsWith("data-layer-") || n === "data-sheet-side") continue;
        if (!ATRIBUTOS.has(n)) hijo.removeAttribute(at.name);
      }
      const h = hijo as HTMLElement;
      if (h.hasAttribute("class")) {
        // Solo las clases del Codex y las de los iconos.
        const clases = (h.getAttribute("class") ?? "").split(/\s+/).filter((c) => /^(sib-[\w-]+|fa[srb]?|fa-[\w-]+)$/.test(c));
        if (clases.length) h.setAttribute("class", clases.join(" ")); else h.removeAttribute("class");
      }
      if (h.hasAttribute("style")) {
        const s = limpiarEstilo(h.getAttribute("style") ?? "");
        if (s) h.setAttribute("style", s); else h.removeAttribute("style");
      }
      if (h.hasAttribute("src")) {
        const url = urlDe(d, h.getAttribute("src"));
        if (url) h.setAttribute("src", url); else h.removeAttribute("src");
      }
      if (h.hasAttribute("poster")) {
        const url = urlDe(d, h.getAttribute("poster"));
        if (url) h.setAttribute("poster", url); else h.removeAttribute("poster");
      }
      if (tag === "video") { h.setAttribute("controls", ""); h.setAttribute("playsinline", ""); h.removeAttribute("autoplay"); }
      colocar(h);
      recorrer(hijo);
    }
  };
  recorrer(raiz);
  return raiz.innerHTML;
}

/** Texto plano de una página (para buscar y para el índice). */
export const textoDe = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/* ----------------------------------------------- marcadores y recientes -- */

const leer = <T,>(k: string, defecto: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") as T; } catch { return defecto; } };
const guardar = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };

export type Marcador = { indice: number; etiqueta: string };
export const marcadores = (doc: string): Marcador[] => leer(`hermandad:codex-marcadores:${doc}`, []);
export const ponerMarcadores = (doc: string, m: Marcador[]) => guardar(`hermandad:codex-marcadores:${doc}`, m);
export const favoritos = (): string[] => leer("hermandad:codex-favoritos", []);
export const ponerFavoritos = (f: string[]) => guardar("hermandad:codex-favoritos", f);
export const recientes = (): string[] => leer("hermandad:codex-recientes", []);
export function apuntarReciente(id: string) {
  guardar("hermandad:codex-recientes", [id, ...recientes().filter((x) => x !== id)].slice(0, 20));
}

/* ---------------------------------------------------- lectura compartida -- */
/* jugadorId null = el máster (con su sesión). Lo comprueba el servidor. */

export type Lectura = {
  id: string; documento_id: string; titulo: string; anfitrion: string; indice: number; pliego: boolean; viva: boolean;
  invitados: { id: string; nombre: string; unido: boolean }[];
};
export type Invitacion = { id: string; documento_id: string; titulo: string; anfitrion: string };

export async function abrirLectura(jugadorId: string | null, doc: string, invitados: string[]): Promise<string> {
  return ok(await supabase.rpc("abrir_lectura", { p_jugador: jugadorId, p_doc: doc, p_invitados: invitados }));
}
export async function moverLectura(jugadorId: string | null, id: string, indice: number, pliego: boolean): Promise<void> {
  ok(await supabase.rpc("mover_lectura", { p_jugador: jugadorId, p_id: id, p_indice: indice, p_pliego: pliego }));
}
export async function cerrarLectura(jugadorId: string | null, id: string): Promise<void> {
  ok(await supabase.rpc("cerrar_lectura", { p_jugador: jugadorId, p_id: id }));
}
export async function unirseLectura(jugadorId: string, id: string, si: boolean): Promise<void> {
  ok(await supabase.rpc("unirse_lectura", { p_jugador: jugadorId, p_id: id, p_si: si }));
}
export async function verLectura(jugadorId: string | null, id: string): Promise<Lectura> {
  return ok(await supabase.rpc("get_lectura", { p_jugador: jugadorId, p_id: id }));
}
export async function misInvitaciones(jugadorId: string): Promise<Invitacion[]> {
  return ok(await supabase.rpc("mis_invitaciones_lectura", { p_jugador: jugadorId })) ?? [];
}
