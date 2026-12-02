// Cómo se lee un mensaje de Discord: prefijo de tipo, habilidad, tirada y #master.

/** Prefijos que se pueden escribir en Discord ("accion: me escondo…"). */
const PREFIJOS: [RegExp, string][] = [
  [/^(pensamiento|pienso|piensa)$/, "pensamiento"],
  [/^(charla|digo|dice)$/, "charla"],
  [/^(accion|hago)$/, "accion"],
  [/^(con|entre ?pj)$/, "entre_pj"],
  [/^(comercio|compro|vendo|compra|venta)$/, "comercio"],
  [/^(trueque|cambio)$/, "trueque"],
  [/^(prueba|tirada)$/, "prueba"],
  [/^(entrenamiento|entreno|entrenar)$/, "entrenamiento"],
  [/^(artesania)$/, "artesania"],
  [/^(profesion|trabajo)$/, "profesion"],
  [/^(investigar|investigo|investigacion)$/, "investigar"],
];

const HABILIDADES = [
  "Acrobacias", "Artesanía", "Averiguar intenciones", "Conocimiento de conjuros", "Conocimiento (arcano)",
  "Conocimiento (dungeons)", "Conocimiento (geografía)", "Conocimiento (historia)", "Conocimiento (ingeniería)",
  "Conocimiento (local)", "Conocimiento (naturaleza)", "Conocimiento (nobleza)", "Conocimiento (los planos)",
  "Conocimiento (religión)", "Diplomacia", "Disfrazarse", "Engañar", "Escapismo", "Interpretar", "Intimidar",
  "Inutilizar mecanismo", "Juego de manos", "Lingüística", "Montar", "Nadar", "Percepción", "Profesión", "Sanar",
  "Sigilo", "Supervivencia", "Tasación", "Trato con animales", "Trepar", "Usar objeto mágico", "Volar",
];

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Tipo, destinatario, habilidad y tirada a partir del texto ("prueba: Sigilo, saco 17…"). */
export function interpretar(texto: string) {
  let tipo = "charla";
  let resto = texto;
  const m = /^\s*\[?([\p{L} ]{2,20}?)\]?\s*[:：]\s*/u.exec(texto);
  if (m) {
    const palabra = sinTildes(m[1].trim());
    const hit = PREFIJOS.find(([re]) => re.test(palabra));
    if (hit) {
      tipo = hit[1];
      resto = texto.slice(m[0].length);
    }
  }
  const llano = sinTildes(resto);
  const habilidad = HABILIDADES.find((h) => llano.startsWith(sinTildes(h))) ??
    (tipo === "artesania" ? "Artesanía" : tipo === "profesion" ? "Profesión" : null);
  const t = /\b(?:saco|saque|tirada|resultado|total)\s*:?\s*(-?\d{1,3})\b/.exec(llano);
  const pideMaster = /#\s*master\b/.test(llano);
  return { tipo, texto: resto.replace(/#\s*m[aá]ster\b/i, "").trim(), habilidad, tirada: t ? Number(t[1]) : null, pideMaster };
}

