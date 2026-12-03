/* =============================================================================
   Las fuentes que usan los documentos del Codex (las del editor de Foundry son
   de Windows: Georgia, Palatino, Segoe Script…). Se declaran con su mismo
   nombre: el equipo que la tiene instalada usa la suya (local()) y el que no
   (un móvil), una libre parecida que sirve la app. Así el HTML de Foundry no
   cambia. Gelasio tiene las medidas de Georgia: los saltos de línea coinciden.
   Licencias: OFL 1.1 (Yellowtail, Apache 2.0).
   ============================================================================= */
import gelasio400 from "@fontsource/gelasio/files/gelasio-latin-400-normal.woff2?url";
import gelasio400i from "@fontsource/gelasio/files/gelasio-latin-400-italic.woff2?url";
import gelasio700 from "@fontsource/gelasio/files/gelasio-latin-700-normal.woff2?url";
import gelasio700i from "@fontsource/gelasio/files/gelasio-latin-700-italic.woff2?url";
import garamond400 from "@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2?url";
import garamond400i from "@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff2?url";
import garamond700 from "@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff2?url";
import garamond700i from "@fontsource/eb-garamond/files/eb-garamond-latin-700-italic.woff2?url";
import goudy400 from "@fontsource/sorts-mill-goudy/files/sorts-mill-goudy-latin-400-normal.woff2?url";
import goudy400i from "@fontsource/sorts-mill-goudy/files/sorts-mill-goudy-latin-400-italic.woff2?url";
import tinos400 from "@fontsource/tinos/files/tinos-latin-400-normal.woff2?url";
import tinos400i from "@fontsource/tinos/files/tinos-latin-400-italic.woff2?url";
import tinos700 from "@fontsource/tinos/files/tinos-latin-700-normal.woff2?url";
import tinos700i from "@fontsource/tinos/files/tinos-latin-700-italic.woff2?url";
import arimo400 from "@fontsource/arimo/files/arimo-latin-400-normal.woff2?url";
import arimo400i from "@fontsource/arimo/files/arimo-latin-400-italic.woff2?url";
import arimo700 from "@fontsource/arimo/files/arimo-latin-700-normal.woff2?url";
import arimo700i from "@fontsource/arimo/files/arimo-latin-700-italic.woff2?url";
import dancing400 from "@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2?url";
import dancing700 from "@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff2?url";
import kalam400 from "@fontsource/kalam/files/kalam-latin-400-normal.woff2?url";
import kalam700 from "@fontsource/kalam/files/kalam-latin-700-normal.woff2?url";
import yellowtail400 from "@fontsource/yellowtail/files/yellowtail-latin-400-normal.woff2?url";
import comic400 from "@fontsource/comic-neue/files/comic-neue-latin-400-normal.woff2?url";
import comic400i from "@fontsource/comic-neue/files/comic-neue-latin-400-italic.woff2?url";
import comic700 from "@fontsource/comic-neue/files/comic-neue-latin-700-normal.woff2?url";

type Cara = { peso: 400 | 700; cursiva: boolean; url: string };
const serie = (c: [string, string, string, string]): Cara[] => [
  { peso: 400, cursiva: false, url: c[0] }, { peso: 400, cursiva: true, url: c[1] },
  { peso: 700, cursiva: false, url: c[2] }, { peso: 700, cursiva: true, url: c[3] },
];
const GELASIO = serie([gelasio400, gelasio400i, gelasio700, gelasio700i]);
const GARAMOND = serie([garamond400, garamond400i, garamond700, garamond700i]);
const TINOS = serie([tinos400, tinos400i, tinos700, tinos700i]);
const ARIMO = serie([arimo400, arimo400i, arimo700, arimo700i]);
const GOUDY = serie([goudy400, goudy400i, goudy400, goudy400i]);
const COMIC = serie([comic400, comic400i, comic700, comic400i]);
// Las manuscritas no tienen cursiva propia (ya lo son).
const DANCING = serie([dancing400, dancing400, dancing700, dancing700]);
const KALAM = serie([kalam400, kalam400, kalam700, kalam700]);
const YELLOWTAIL = serie([yellowtail400, yellowtail400, yellowtail400, yellowtail400]);

/** Nombre de Windows → la libre que lo sustituye. */
const SUSTITUTAS: [string, Cara[]][] = [
  ["Georgia", GELASIO], ["Palatino Linotype", GELASIO], ["Palatino", GELASIO], ["Book Antiqua", GELASIO],
  ["Constantia", GELASIO], ["Century Schoolbook", GELASIO], ["Garamond", GARAMOND], ["Goudy Old Style", GOUDY],
  ["Times New Roman", TINOS], ["Arial", ARIMO], ["Verdana", ARIMO], ["Comic Sans MS", COMIC],
  ["Segoe Script", DANCING], ["Lucida Handwriting", DANCING], ["Segoe Print", KALAM], ["Brush Script MT", YELLOWTAIL],
];

/** Los nombres locales de cada cara («Georgia Bold Italic»…), para que use la instalada si la hay. */
function locales(familia: string, peso: number, cursiva: boolean): string {
  const sufijo = [peso === 700 ? "Bold" : "", cursiva ? "Italic" : ""].filter(Boolean).join(" ");
  const nombres = sufijo ? [`${familia} ${sufijo}`, `${familia.replace(/\s+/g, "")}-${sufijo.replace(/\s+/g, "")}`] : [familia, familia.replace(/\s+/g, "")];
  return nombres.map((n) => `local("${n}")`).join(", ");
}

let puestas = false;
/** Declara las fuentes una vez (solo se descargan las que use alguna página). */
export function ponerFuentesCodex() {
  if (puestas || typeof document === "undefined") return;
  puestas = true;
  const css = SUSTITUTAS.flatMap(([familia, caras]) => caras.map((c) =>
    `@font-face{font-family:"${familia}";font-style:${c.cursiva ? "italic" : "normal"};font-weight:${c.peso};font-display:swap;` +
    `src:${locales(familia, c.peso, c.cursiva)}, url("${c.url}") format("woff2");}`)).join("\n");
  const estilo = document.createElement("style");
  estilo.dataset.codex = "fuentes";
  estilo.textContent = css;
  document.head.append(estilo);
}
