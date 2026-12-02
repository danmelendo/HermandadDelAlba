// Cómo se lee un mensaje de Discord: prefijo de tipo, qué se tira, tomar 10/20,
// modificadores y #master. El dado lo tira la base de datos al insertar
// (trigger publicacion_tirada), con los bonificadores de la ficha.

/** Prefijos que se pueden escribir en Discord ("accion: me escondo…"). */
const PREFIJOS: [RegExp, string][] = [
  [/^(pensamiento|pienso|piensa)$/, "pensamiento"],
  [/^(charla|digo|dice)$/, "charla"],
  [/^(accion|hago)$/, "accion"],
  [/^(con|entre ?pj)$/, "entre_pj"],
  [/^(comercio|compro|vendo|compra|venta)$/, "comercio"],
  [/^(trueque|cambio)$/, "trueque"],
  [/^(prueba|tirada|tiro|salvacion|salv|dados)$/, "prueba"],
  [/^(ataque|ataco|combate)$/, "accion"],
  [/^(entrenamiento|entreno|entrenar)$/, "entrenamiento"],
  [/^(artesania)$/, "artesania"],
  [/^(profesion|trabajo)$/, "profesion"],
  [/^(investigar|investigo|investigacion)$/, "investigar"],
];

/** Nombres que se reconocen al principio del texto → qué se tira. Los largos primero. */
const TIRADAS: [string, string][] = ([
  ["acrobacias", "hab:acrobacias"], ["artesania", "hab:artesania"], ["averiguar intenciones", "hab:averiguar-intenciones"],
  ["conocimiento de conjuros", "hab:conocimiento-conjuros"], ["conocimiento arcano", "hab:conocimiento-arcano"],
  ["conocimiento dungeons", "hab:conocimiento-dungeons"], ["conocimiento geografia", "hab:conocimiento-geografia"],
  ["conocimiento historia", "hab:conocimiento-historia"], ["conocimiento ingenieria", "hab:conocimiento-ingenieria"],
  ["conocimiento local", "hab:conocimiento-local"], ["conocimiento naturaleza", "hab:conocimiento-naturaleza"],
  ["conocimiento nobleza", "hab:conocimiento-nobleza"], ["conocimiento los planos", "hab:conocimiento-planos"],
  ["conocimiento planos", "hab:conocimiento-planos"], ["conocimiento religion", "hab:conocimiento-religion"],
  ["diplomacia", "hab:diplomacia"], ["disfrazarse", "hab:disfrazarse"], ["enganar", "hab:enganar"], ["escapismo", "hab:escapismo"],
  ["interpretar", "hab:interpretar"], ["intimidar", "hab:intimidar"], ["inutilizar mecanismo", "hab:inutilizar-mecanismo"],
  ["juego de manos", "hab:juego-de-manos"], ["linguistica", "hab:linguistica"], ["montar", "hab:montar"], ["nadar", "hab:nadar"],
  ["percepcion", "hab:percepcion"], ["profesion", "hab:profesion"], ["sanar", "hab:sanar"], ["sigilo", "hab:sigilo"],
  ["supervivencia", "hab:supervivencia"], ["tasacion", "hab:tasacion"], ["trato con animales", "hab:trato-animales"],
  ["trepar", "hab:trepar"], ["usar objeto magico", "hab:usar-objeto-magico"], ["volar", "hab:volar"],
  ["fortaleza", "salv:fort"], ["reflejos", "salv:ref"], ["voluntad", "salv:vol"],
  ["fuerza", "car:fue"], ["destreza", "car:des"], ["constitucion", "car:con"], ["inteligencia", "car:int"],
  ["sabiduria", "car:sab"], ["carisma", "car:car"], ["iniciativa", "ini"], ["bmc", "bmc"], ["maniobra", "bmc"], ["d20", "d20"],
  ["ataque a distancia", "ataque:dist"], ["a distancia", "ataque:dist"], ["distancia", "ataque:dist"],
  ["ataque cuerpo a cuerpo", "ataque:cac"], ["cuerpo a cuerpo", "ataque:cac"], ["ataque", "ataque:cac"],
] as [string, string][]).sort((a, b) => b[0].length - a[0].length);

/** Sin tildes, sin paréntesis y en minúsculas: "Conocimiento (Arcano)" → "conocimiento arcano". */
const llanear = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[()]/g, " ").replace(/[ \t]+/g, " ");

export type Interpretado = {
  tipo: string;
  texto: string;
  que: string | null;
  modo: "d20" | "10" | "20";
  extra: number;
  pideMaster: boolean;
};

export function interpretar(texto: string): Interpretado {
  let tipo = "charla";
  let resto = texto;
  const m = /^\s*\[?([\p{L} ]{2,20}?)\]?\s*[:：]\s*/u.exec(texto);
  if (m) {
    const palabra = llanear(m[1].trim());
    const hit = PREFIJOS.find(([re]) => re.test(palabra));
    if (hit) {
      tipo = hit[1];
      resto = texto.slice(m[0].length);
    }
  }

  let que: string | null = null;
  let modo: "d20" | "10" | "20" = "d20";
  let extra = 0;
  // "ataque: …" sin decir cuál: cuerpo a cuerpo.
  const esAtaque = !!m && /^(ataque|ataco|combate)$/.test(llanear(m[1].trim()));
  // Una fórmula en cualquier sitio ("2d6+3", "1d8 − 1"): eso es lo que se tira.
  // (En charla y pensamientos no se tira nada, aunque salga "1d20" en el texto.)
  const dados = /\b([1-9]|1[0-9]|20)d(2|3|4|6|8|10|12|20|100)\b\s*(?:([+\-−])\s*(\d{1,2})\b)?/i.exec(resto);
  if (dados && !["pensamiento", "charla"].includes(tipo)) {
    que = dados[1] === "1" && dados[2] === "20" ? "d20" : `dados:${dados[1]}d${dados[2]}`;
    if (dados[3]) extra = (dados[3] === "+" ? 1 : -1) * Number(dados[4]);
  } else if (!["pensamiento", "charla"].includes(tipo)) {
    // "salvación de reflejos", "tirada de sigilo"…: fuera la muletilla.
    const llano = llanear(resto).replace(/^\s*(salvacion|tirada|prueba)( de)?\s+/, "").trimStart();
    const hit = TIRADAS.find(([n]) => llano.startsWith(n) && !/[a-z]/.test(llano.charAt(n.length)));
    if (hit) {
      que = hit[1];
      const tras = llano.slice(hit[0].length);
      const mod = /^\s*([+\-−])\s?(\d{1,2})\b/.exec(tras);
      if (mod) extra = (mod[1] === "+" ? 1 : -1) * Number(mod[2]);
    } else if (tipo === "artesania" || tipo === "profesion") {
      que = `hab:${tipo}`;
    } else if (esAtaque) {
      que = "ataque:cac";
    }
    const toma = /\btom(?:o|a|ar)\s*(10|20)\b/.exec(llanear(resto));
    if (que && toma && (que.startsWith("hab:") || que.startsWith("car:"))) modo = toma[1] as "10" | "20";
  }

  const pideMaster = /#\s*master\b/.test(llanear(resto));
  return { tipo, texto: resto.replace(/#\s*m[aá]ster\b/i, "").trim(), que, modo, extra, pideMaster };
}
