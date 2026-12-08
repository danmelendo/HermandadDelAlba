/* Texto de la app → HTML de Foundry. Aparte de exportar.ts (que lleva los datos
   de reglas) para que el módulo de Foundry lo use sin cargar el catálogo. */
import { bloques, enLinea, type Linea, type Trozo } from "../discordmd";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Texto sin formato (rasgos, dotes, notas) → párrafos. */
export const parrafos = (t: string) =>
  t.trim() ? t.trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("") : "";

function trozos(ts: Trozo[]): string {
  return ts.map((t) => {
    switch (t.tipo) {
      case "texto": return esc(t.texto).replace(/\n/g, "<br>");
      case "codigo": return `<code>${esc(t.texto)}</code>`;
      case "enlace": return `<a href="${esc(t.url)}">${trozos(t.dentro)}</a>`;
      case "negrita": return `<strong>${trozos(t.dentro)}</strong>`;
      case "cursiva": return `<em>${trozos(t.dentro)}</em>`;
      case "subrayado": return `<u>${trozos(t.dentro)}</u>`;
      case "tachado": return `<s>${trozos(t.dentro)}</s>`;
      default: return trozos(t.dentro); // spoiler
    }
  }).join("");
}

// Las imágenes del trasfondo: las subidas a la app (imagen:12) no se ven desde Foundry; las https sí.
const IMAGEN = /^!\[([^\]]*)\]\((?:imagen:\d+|(https:\/\/[^\s)]+))\)$/;
const lineas = (t: string) => t.split("\n").map((l) => {
  const m = IMAGEN.exec(l.trim());
  return m ? (m[2] ? `<img src="${esc(m[2])}" alt="${esc(m[1])}">` : "") : trozos(enLinea(l));
}).filter(Boolean).join("<br>");

function bloque(b: Linea): string {
  switch (b.tipo) {
    case "parrafo": { const h = lineas(b.texto); return h ? `<p>${h}</p>` : ""; }
    case "titulo": return `<h${b.nivel}>${trozos(enLinea(b.texto))}</h${b.nivel}>`;
    case "pequeno": return `<p><small>${trozos(enLinea(b.texto))}</small></p>`;
    case "cita": return `<blockquote>${b.lineas.map(bloque).join("")}</blockquote>`;
    case "lista": {
      const t = b.numerada ? "ol" : "ul";
      return `<${t}${b.numerada && b.inicio !== 1 ? ` start="${b.inicio}"` : ""}>${b.items.map((i) => `<li>${trozos(enLinea(i))}</li>`).join("")}</${t}>`;
    }
    case "codigo": return `<pre>${esc(b.texto)}</pre>`;
  }
}

/** El texto con formato de la app (el de Discord: el trasfondo, la descripción de un objeto) → HTML de Foundry. */
export const conFormatoAHtml = (t: string) => bloques(t).map(bloque).join("");
