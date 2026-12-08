/* =============================================================================
   Codex HDA → la app. Los documentos del módulo «HDA · Codex»
   (sistema-informacion-biblioteca) son diarios de Foundry con sus marcas; aquí
   se convierten en lo que guarda la app (codex_documentos) y sus imágenes se
   suben en WebP (función «codex»). Foundry manda: la app solo los lee.

   docDesdeDatos() no toca Foundry (la usa también el script de prueba con un
   .json del Codex); el resto sí.
   ============================================================================= */

import { limpiarEnlaces } from "../../src/lib/foundry/pf1";

type Obj = Record<string, any>;
export const CODEX = "sistema-informacion-biblioteca";
const CATEGORIAS = ["book", "letter", "scroll", "map", "note"];
// Las plantillas por defecto del Codex (si el documento no elige otra).
const PLANTILLA_DEFECTO: Record<string, string> = {
  book: "CodexHDA/Plantillas/Libros/Libro 0.png",
  letter: "CodexHDA/Plantillas/Cartas/Carta1.png",
  map: "CodexHDA/Plantillas/Mapas/Mapa1.png",
};
export const CARPETA_PLANTILLAS: Record<string, string> = {
  book: "CodexHDA/Plantillas/Libros", letter: "CodexHDA/Plantillas/Cartas", scroll: "CodexHDA/Plantillas/Pergaminos",
  map: "CodexHDA/Plantillas/Mapas", note: "CodexHDA/Plantillas/Notas",
};

/** «/CodexHDA/Cartas/Carta%20del%20Puente/papel.png» → «CodexHDA/Cartas/Carta del Puente/papel.png». Lo externo, tal cual. */
export function normalizarRuta(ruta: unknown): string {
  let r = String(ruta ?? "").trim();
  if (!r || /^(data:|blob:)/i.test(r)) return "";
  if (/^https?:\/\//i.test(r)) {
    try {
      const u = new URL(r);
      if (typeof location !== "undefined" && u.origin === location.origin) r = u.pathname;
      else return r; // externa (https): se queda
    } catch { return ""; }
  }
  // Tramo a tramo y del todo: Foundry guarda las comas como %2C, y decodeURI no las traduce.
  return r.replace(/^\/+/, "").split("/").map((t) => { try { return decodeURIComponent(t); } catch { return t; } }).join("/");
}

const esLocal = (r: string) => !!r && !/^https?:\/\//i.test(r);

/** Cambia cada src="…" del HTML por su ruta normalizada (así la app la encuentra en codex_recursos). */
function normalizarHtml(html: string): string {
  return html.replace(/(\ssrc\s*=\s*)(["'])(.*?)\2/gi, (_m, pre: string, q: string, v: string) => `${pre}${q}${normalizarRuta(v) || v}${q}`);
}

const escaparRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** «@UUID[…]» sin etiqueta → con el nombre del documento, si Foundry lo encuentra (en la prueba fuera de Foundry, no). */
function conNombres(html: string): string {
  const buscar = (globalThis as any).fromUuidSync;
  if (typeof buscar !== "function") return html;
  return html.replace(/@UUID\[([^\]]+)\](?!\{)/g, (m, uuid: string) => {
    try { const doc = buscar(uuid); return doc?.name ? `@UUID[${uuid}]{${doc.name}}` : m; } catch { return m; }
  });
}

/** Una página: su HTML con las rutas normalizadas y los enlaces y tiradas de Foundry como texto. Las de imagen,
    con la imagen de fondo (sib-page-source-image) y, encima, lo que tengan escrito. */
function htmlDePagina(p: Obj): string {
  const texto = limpiarEnlaces(conNombres(normalizarHtml(String(p.text?.content ?? ""))));
  if (p.type !== "image" || !p.src) return texto;
  const src = normalizarRuta(p.src);
  const sinEsa = texto.replace(new RegExp(`<img[^>]*\\ssrc=["']${escaparRe(src)}["'][^>]*>`, "i"), "");
  return `<img class="sib-page-source-image" data-sib-source-page-image="true" src="${src}" alt="">${sinEsa}`;
}

/** Sin los bloques secretos de Foundry (<section class="secret">), que solo ve el máster. */
const SECRETO = /<section\b[^>]*\bclass\s*=\s*["'][^"']*\bsecret\b[^"']*["'][^>]*>[\s\S]*?<\/section>/gi;
const sinSecretos = (html: string) => html.replace(SECRETO, "");

/** Los datos de un diario (toObject() o el .json del Codex) → el documento de la app. */
export function docDesdeDatos(d: Obj, id: string, carpeta: string[], plantillaDefecto = ""): Obj {
  const f: Obj = d.flags?.[CODEX] ?? {};
  const categoria = CATEGORIAS.includes(f.documentType) ? f.documentType : "note";
  const img: Obj = f.libraryImages ?? {};
  const etiquetas = Array.isArray(f.catalogTags) ? f.catalogTags : String(f.catalogTags ?? "").split(",");
  const plantilla = normalizarRuta(f.categoryBaseTemplates?.[categoria])
    || (categoria === "book" ? normalizarRuta(f.bookSpreadImage) : "")
    || plantillaDefecto || PLANTILLA_DEFECTO[categoria] || "";
  const paginas = [...(d.pages ?? [])]
    .sort((a: Obj, b: Obj) => (a.sort ?? 0) - (b.sort ?? 0))
    .map((p: Obj, i: number) => {
      const entero = p.type === "text" || p.type === "image" ? htmlDePagina(p) : "";
      const publico = sinSecretos(entero);
      return {
        id: String(p._id ?? `p${i + 1}`),
        nombre: String(p.name ?? ""),
        tipo: String(p.type ?? "text"),
        mostrar_titulo: p.flags?.[CODEX]?.showPageTitle !== false,
        fondo: String(p.flags?.[CODEX]?.pageBackground ?? "parchment"),
        html: publico,
        // Con los secretos, solo si los había (get_codex no se lo da al jugador).
        ...(publico !== entero ? { html_master: entero } : {}),
      };
    });
  return {
    id,
    titulo: String(d.name ?? "Sin título"),
    categoria,
    carpeta,
    resumen: f.summary ?? null,
    propietario: f.catalogOwner ?? null,
    etiquetas: etiquetas.map((t: unknown) => String(t).trim()).filter(Boolean),
    portada: normalizarRuta(img.cover) || null,
    escena: normalizarRuta(img.display) || null,
    contraportada: categoria === "book" ? normalizarRuta(img.backCover) || null : null,
    plantilla: plantilla || null,
    area: f.categoryPageAreas?.[categoria] ?? null,
    areas_libro: f.spreadPageAreas ?? null,
    solo_inventario: f.itemAccessOnly === true,
    paginas,
  };
}

/** Todas las rutas de imágenes y vídeos que usa un documento (solo las de Foundry). */
export function rutasDe(doc: Obj): string[] {
  const rutas = new Set<string>();
  for (const k of ["portada", "escena", "contraportada", "plantilla"]) if (doc[k]) rutas.add(doc[k]);
  for (const p of doc.paginas ?? []) for (const m of String(p.html_master ?? p.html).matchAll(/\ssrc\s*=\s*(["'])(.*?)\1/gi)) rutas.add(m[2]);
  return [...rutas].filter(esLocal);
}

/* ----------------------------------------------------------- en Foundry -- */

/** ¿Está el Codex instalado y activo en este mundo? */
export const hayCodex = () => !!game.modules.get(CODEX)?.active;

/** Los diarios que están en el catálogo del Codex. */
export const diariosCodex = (): any[] => game.journal.filter((j: any) => j.getFlag(CODEX, "inLibrary") === true);

function carpetaDe(j: any): string[] {
  const out: string[] = [];
  for (let f = j.folder; f; f = f.folder) out.unshift(f.name);
  return out;
}

/** Los personajes de los jugadores a los que se ha dado permiso en el diario (Observador o más, a cada uno:
    el permiso por defecto no cuenta). En la app, también pueden leerlo. */
function lectoresDe(j: any): string[] {
  const usuarios = game.users.filter((u: any) => !u.isGM && Number(j.ownership?.[u.id] ?? -1) >= 2);
  return game.actors
    .filter((a: any) => a.type === "character" && usuarios.some((u: any) => a.testUserPermission(u, "OWNER")))
    .map((a: any) => a.id);
}

const plantillasCarpeta = new Map<string, Promise<string>>();
/** Sin plantilla elegida (pergaminos, notas): la primera imagen de su carpeta, como hace el Codex. */
function primeraPlantilla(categoria: string): Promise<string> {
  if (!plantillasCarpeta.has(categoria)) {
    plantillasCarpeta.set(categoria, (async () => {
      try {
        const FP = foundry.applications?.apps?.FilePicker ?? (globalThis as any).FilePicker;
        const r = await FP.browse("data", CARPETA_PLANTILLAS[categoria]);
        return normalizarRuta((r.files ?? []).find((x: string) => /\.(png|webp|jpe?g)$/i.test(x)) ?? "");
      } catch { return ""; }
    })());
  }
  return plantillasCarpeta.get(categoria)!;
}

async function docDeDiario(j: any): Promise<Obj> {
  const datos = j.toObject();
  const cat = j.getFlag(CODEX, "documentType");
  const defecto = !j.getFlag(CODEX, "categoryBaseTemplates")?.[cat] && !PLANTILLA_DEFECTO[cat] ? await primeraPlantilla(cat) : "";
  return docDesdeDatos(datos, j.id, carpetaDe(j), defecto);
}

/** Un SVG listo para dibujar, a 2000 px por el lado largo (es vectorial: sale nítido). */
async function svgADibujo(blob: Blob): Promise<{ img: HTMLImageElement; ancho: number; alto: number; soltar: () => void }> {
  const texto = await blob.text();
  const num = (re: RegExp) => Number(re.exec(texto)?.[1]) || 0;
  const caja = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(texto);
  let w = num(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)(?:px)?["']/i) || Number(caja?.[1]) || 1600;
  let h = num(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)(?:px)?["']/i) || Number(caja?.[2]) || 1600;
  const escala = 2000 / Math.max(w, h);
  w = Math.round(w * escala);
  h = Math.round(h * escala);
  const url = URL.createObjectURL(new Blob([texto], { type: "image/svg+xml" }));
  const img = new Image(w, h);
  img.src = url;
  await img.decode();
  return { img, ancho: w, alto: h, soltar: () => URL.revokeObjectURL(url) };
}

/** Una imagen de Foundry (PNG, JPG, WebP o SVG) → WebP con su transparencia, como mucho 2400 px por lado (o `maxLado`). */
export async function aWebp(blob: Blob, maxLado = 2400): Promise<{ datos: Blob; ancho: number; alto: number; tipo: string }> {
  let fuente: CanvasImageSource, w: number, h: number, soltar: () => void;
  if (blob.type === "image/svg+xml") {
    const s = await svgADibujo(blob);
    ({ ancho: w, alto: h, soltar } = s);
    fuente = s.img;
  } else {
    const bmp = await createImageBitmap(blob);
    fuente = bmp;
    w = bmp.width;
    h = bmp.height;
    soltar = () => bmp.close();
  }
  const escala = Math.min(1, maxLado / Math.max(w, h));
  const ancho = Math.round(w * escala), alto = Math.round(h * escala);
  const lienzo = document.createElement("canvas");
  lienzo.width = ancho;
  lienzo.height = alto;
  lienzo.getContext("2d")!.drawImage(fuente, 0, 0, ancho, alto);
  soltar();
  const datos = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/webp", 0.86));
  if (!datos) throw new Error("No se pudo convertir a WebP");
  return { datos, ancho, alto, tipo: "image/webp" };
}

const enBase64 = (b: Blob) => new Promise<string>((ok, mal) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ""));
  r.onerror = () => mal(r.error);
  r.readAsDataURL(b);
});

/** Sube una imagen (o un vídeo pequeño) si no está ya o ha cambiado. También la usan las habitaciones (espacios.ts). */
export async function subirRecurso(ruta: string, conocidos: Record<string, string>, clave: string, sb: { url: string; key: string }, maxLado = 2400): Promise<void> {
  const url = `/${ruta.split("/").map(encodeURIComponent).join("/")}`;
  const cabeza = await fetch(url, { method: "HEAD" });
  if (!cabeza.ok) throw new Error(`No está en Foundry: ${ruta}`);
  const etag = cabeza.headers.get("etag") ?? cabeza.headers.get("last-modified") ?? "";
  if (ruta in conocidos && etag && conocidos[ruta] === etag) return;
  const bajado = await (await fetch(url)).blob();
  const original = /\.svg$/i.test(ruta) && bajado.type !== "image/svg+xml" ? new Blob([bajado], { type: "image/svg+xml" }) : bajado;
  let datos: Blob, ancho = 0, alto = 0, tipo = original.type;
  if (/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(original.type) || /\.(png|jpe?g|webp|svg)$/i.test(ruta)) {
    ({ datos, ancho, alto, tipo } = await aWebp(original, maxLado));
  } else if (/^video\/(webm|mp4)$/.test(original.type) && original.size <= 12 * 1024 * 1024) {
    datos = original;
  } else {
    throw new Error(`No se sube (tipo ${original.type || "?"} o demasiado grande): ${ruta}`);
  }
  const r = await fetch(`${sb.url}/functions/v1/codex`, {
    method: "POST",
    headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ clave, ruta, etag, ancho, alto, tipo, datos: await enBase64(datos) }),
  });
  if (!r.ok) throw new Error(`Al subir ${ruta}: ${(await r.text()).slice(0, 200)}`);
  conocidos[ruta] = etag;
}

type Rpc = (fn: string, args: Obj) => Promise<any>;

/** Sube a la app los diarios del Codex (y sus imágenes). `todos`: además, quita de la app lo que ya no está. */
export async function subirCodex(rpc: Rpc, clave: string, sb: { url: string; key: string }, diarios: any[], todos: boolean, log: (...a: unknown[]) => void) {
  const conocidos: Record<string, string> = (await rpc("foundry_codex_recursos", { p_clave: clave })) ?? {};
  let imagenes = 0;
  for (const j of diarios) {
    const doc = await docDeDiario(j);
    for (const ruta of rutasDe(doc)) {
      const antes = conocidos[ruta];
      try {
        await subirRecurso(ruta, conocidos, clave, sb);
        if (conocidos[ruta] !== antes) imagenes++;
      } catch (e) {
        console.warn(`hermandad-sync | Codex «${j.name}»:`, e instanceof Error ? e.message : e);
      }
    }
    await rpc("foundry_codex", { p_clave: clave, p_doc: doc, p_lectores: lectoresDe(j) });
  }
  if (todos) await rpc("foundry_codex_conservar", { p_clave: clave, p_ids: diariosCodex().map((j: any) => j.id) });
  log(`Codex: ${diarios.length} documentos subidos${imagenes ? ` (${imagenes} imágenes nuevas)` : ""}.`);
}
