/* =============================================================================
   Foundry (sistema pf1) → ficha de Roleros.

   Sirve para las dos entradas:
     · el JSON que exporta Foundry (clic derecho en el actor → Export Data):
       trae los datos "de origen", sin totales; aquí se calculan como en el
       Manual básico (ataque base y salvaciones por clase, CA por armadura…);
     · el módulo roleros-sync, que manda el actor ya preparado por Foundry:
       si llegan los totales (`total`, `mod`, `max`), mandan ellos.

   Lo que no está en la ficha (los objetos) va aparte, al petate.
   Todo es defensivo: un campo que falta se queda sin poner, nunca rompe.
   ============================================================================= */
import { conTotales, defHabilidad, esObjeto, HABILIDADES, modificador, PENALIZADOR, type Atributo, type DatosHabilidad, type Item } from "../ficha";

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (esObjeto(v) ? v : {});
const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const txt = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Lo que el conversor necesita del actor: el JSON exportado o lo que arma el módulo. */
export type FuentePf1 = { name?: string; type?: string; system?: Obj; items?: Obj[]; _id?: string };
/** dentro: el id (de Foundry) del contenedor que lo lleva (la mochila). */
/** codex: el diario del Codex HDA que es este objeto (una carta, un libro…), si lo es. */
export type ObjetoFoundry = { id: string; item: string; cantidad: number; notas: string | null; dentro?: string; codex?: string };
export type Conversion = {
  nombre: string;
  ficha: Record<string, unknown>;
  oro: number | null;
  objetos: ObjetoFoundry[];
  avisos: string[];
};

const ATRIBUTOS: [string, string][] = [["str", "fue"], ["dex", "des"], ["con", "con"], ["int", "int"], ["wis", "sab"], ["cha", "car"]];

export const ALINEAMIENTOS: Record<string, string> = {
  lg: "Legal bueno", ng: "Neutral bueno", cg: "Caótico bueno",
  ln: "Legal neutral", tn: "Neutral", n: "Neutral", cn: "Caótico neutral",
  le: "Legal maligno", ne: "Neutral maligno", ce: "Caótico maligno",
};

/** Claves de habilidad de pf1 → clave del catálogo de la ficha. */
export const HAB_PF1: Record<string, string> = {
  acr: "acrobacias", apr: "tasacion", blf: "enganar", clm: "trepar", crf: "artesania", dip: "diplomacia",
  dev: "inutilizar-mecanismo", dis: "disfrazarse", esc: "escapismo", fly: "volar", han: "trato-animales",
  hea: "sanar", int: "intimidar", kar: "conocimiento-arcano", kdu: "conocimiento-dungeons",
  ken: "conocimiento-ingenieria", kge: "conocimiento-geografia", khi: "conocimiento-historia",
  klo: "conocimiento-local", kna: "conocimiento-naturaleza", kno: "conocimiento-nobleza",
  kpl: "conocimiento-planos", kre: "conocimiento-religion", lin: "linguistica", per: "percepcion",
  prf: "interpretar", pro: "profesion", rid: "montar", sen: "averiguar-intenciones", slt: "juego-de-manos",
  spl: "conocimiento-conjuros", ste: "sigilo", sur: "supervivencia", swm: "nadar", umd: "usar-objeto-magico",
};

const TIPOS_OBJETO = new Set(["weapon", "equipment", "consumable", "loot", "container"]);

/** Estados de PF1 (claves de Foundry) en castellano. */
const ESTADOS: Record<string, string> = {
  shaken: "estremecido", frightened: "asustado", panicked: "despavorido", cowering: "acobardado",
  sickened: "indispuesto", nauseated: "mareado", fatigued: "fatigado", exhausted: "exhausto",
  dazed: "atontado", stunned: "aturdido", staggered: "tambaleante", confused: "confundido", dazzled: "deslumbrado",
  blind: "cegado", blinded: "cegado", deaf: "ensordecido", deafened: "ensordecido", entangled: "enredado",
  grappled: "apresado", pinned: "inmovilizado", paralyzed: "paralizado", prone: "tumbado", helpless: "indefenso",
  flatFooted: "desprevenido", "flat-footed": "desprevenido", invisible: "invisible", unconscious: "inconsciente",
  sleep: "dormido", asleep: "dormido", dying: "moribundo", dead: "muerto", stable: "estable", disabled: "incapacitado",
  fascinated: "fascinado", petrified: "petrificado", bleed: "sangrando", energyDrained: "con niveles negativos",
  incorporeal: "incorpóreo", squeezing: "apretujado", anchored: "anclado",
};

/** Qué es lo que enlaza un @UUID sin etiqueta, por el compendio (no trae el nombre). */
const QUE_COMPENDIO: [RegExp, string][] = [
  [/spells/i, "conjuro"], [/feats/i, "dote"], [/weapons|ammo/i, "arma"], [/armors|shields/i, "armadura"],
  [/classes/i, "clase"], [/races/i, "raza"], [/class-abilities|abilities/i, "aptitud"], [/conditions/i, "estado"],
  [/bestiary|monsters|actors/i, "criatura"], [/items|magic|equipment|consumable/i, "objeto"],
];

/** Los enlaces y comandos de Foundry (@UUID, @Condition, @Skill, [[/r 1d6]]…) → texto legible. */
export function limpiarEnlaces(s: string): string {
  return s
    // Con etiqueta: la etiqueta. @UUID[…]{Soltura con un arma}, [[/r 1d6]]{daño}
    .replace(/@[A-Za-z]+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/\[\[[^\]]*\]\]\{([^}]*)\}/g, "$1")
    // Estados, habilidades y distancias.
    .replace(/@Condition\[([^\];]+)[^\]]*\]/g, (_m, k: string) => ESTADOS[k.trim()] ?? k.trim())
    .replace(/@Skill\[([^\];]+)[^\]]*\]/g, (_m, k: string) => {
      const nuestro = HAB_PF1[k.trim()];
      return HABILIDADES.find((h) => h.clave === nuestro)?.nombre ?? k.trim();
    })
    .replace(/@Distance\[([\d.]+)[^\]]*\]/g, "$1 pies")
    // @UUID sin etiqueta: el JSON no trae el nombre; al menos, qué es.
    .replace(/@UUID\[([^\]]*)\]/g, (_m, ruta: string) => `[${QUE_COMPENDIO.find(([re]) => re.test(ruta))?.[1] ?? "enlace"}]`)
    // Cualquier otro comando @Algo[…], fuera; y uno cortado a la mitad al final del texto.
    .replace(/@[A-Za-z]+\[[^\]]*\]/g, "")
    .replace(/@[A-Za-z]+\[[^\]]*$/, "")
    // Tiradas en línea: la fórmula. [[/r 1d6+2 # daño]] → 1d6+2; [[1d4]] → 1d4
    .replace(/\[\[\/?(?:r|roll|gmr|br)?\s*([^\]#]*?)\s*(?:#[^\]]*)?\]\]/g, "$1");
}

/** Envuelve en una marca de Discord sin meter los espacios del borde («** hola**» no vale). */
function envolver(x: string, marca: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(x)!;
  return m[2] ? `${m[1]}${marca}${m[2]}${marca}${m[3]}` : x;
}

/** Como textoPlano, pero conserva el formato con las marcas de Discord (lo que pinta TextoDiscord):
    negrita, cursiva, subrayado, tachado, títulos, listas y citas. Para la biografía (el trasfondo). */
export function textoConFormato(html: unknown, max = 8000): string {
  const h = txt(html)
    // Imágenes con dirección pública: una línea `![pie](https://…)` (TextoConImagenes la pinta).
    // Las que están en el servidor de Foundry no se ven desde fuera: se quitan.
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = /\bsrc\s*=\s*["'](https:\/\/[^"'\s]+)["']/i.exec(tag)?.[1];
      const alt = /\balt\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "";
      return src ? `\n![${alt.replace(/[[\]]/g, "")}](${src})\n` : "";
    })
    .replace(/<(strong|b)(\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi, (_m, _t, _a, x: string) => envolver(x, "**"))
    .replace(/<(em|i)(\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi, (_m, _t, _a, x: string) => envolver(x, "*"))
    .replace(/<u(\s[^>]*)?>([\s\S]*?)<\/u\s*>/gi, (_m, _a, x: string) => envolver(x, "__"))
    .replace(/<(s|del|strike)(\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi, (_m, _t, _a, x: string) => envolver(x, "~~"))
    .replace(/<h1[^>]*>/gi, "\n# ").replace(/<h2[^>]*>/gi, "\n## ").replace(/<h[3-6][^>]*>/gi, "\n### ")
    .replace(/<li[^>]*>/gi, "- ")
    // Las citas: se marcan y, ya en texto, cada línea lleva «> ».
    .replace(/<blockquote[^>]*>/gi, "\n\u0001").replace(/<\/blockquote\s*>/gi, "\u0002\n");
  return textoPlano(h, max)
    .replace(/\u0001([\s\S]*?)(\u0002|$)/g, (_m, x: string) => x.trim().split("\n").map((l) => (l.trim() ? `> ${l}` : ">")).join("\n") + "\n")
    .replace(/[\u0001\u0002]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** HTML de Foundry → texto con saltos de línea. Sin DOM: vale en el navegador y en el módulo. */
export function textoPlano(html: unknown, max = 8000): string {
  const s = limpiarEnlaces(txt(html)
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, ""))
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&times;/g, "×").replace(/&frac12;/g, "½")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    // La traducción pone metros entre paréntesis («30 pies (9 m)»): aquí, solo pies.
    .replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*(?:m|cm|km|kg)\s*\)/g, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Clave estable de lista a partir del id de Foundry (minúsculas ascii, lo exige campo_path). */
const claveDe = (prefijo: string, id: unknown, i: number) => {
  const limpio = txt(id).toLowerCase().replace(/[^a-z0-9]/g, "");
  return limpio ? `${prefijo}-${limpio}` : `${prefijo}-${i + 1}`;
};

/** Clave de lista a partir de un nombre («Visión en la penumbra» → racial-vision-en-la-penumbra). */
const claveNombre = (prefijo: string, nombre: string, i: number) => {
  const limpio = nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return limpio ? `${prefijo}-${limpio}` : `${prefijo}-${i + 1}`;
};

/** Los rasgos raciales escritos en la descripción de la raza. Los compendios de pf1
    no los dan como objetos: van en las secciones «Rasgos raciales…» de la raza,
    uno por punto, «<strong>Nombre</strong>: texto». */
export function racialesDeRaza(html: unknown): { nombre: string; texto: string }[] {
  const out: { nombre: string; texto: string }[] = [];
  for (const seccion of txt(html).split(/(?=<h[1-6][^>]*>)/i)) {
    const titulo = /^<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(seccion)?.[1] ?? "";
    if (!/rasgo|trait/i.test(titulo)) continue;
    for (const m of seccion.matchAll(/<li[^>]*>\s*<(strong|b)>([\s\S]*?)<\/\1>([\s\S]*?)<\/li>/gi)) {
      const nombre = textoPlano(m[2]).replace(/[:.]\s*$/, "").trim();
      const texto = textoPlano(m[3]).replace(/^[:.\s]+/, "");
      if (nombre) out.push({ nombre, texto: texto.charAt(0).toUpperCase() + texto.slice(1) });
    }
  }
  return out;
}

/** Nombre que ve el jugador: si el objeto no está identificado, el de sin identificar. */
function nombreObjeto(it: Obj): string {
  const s = o(it.system);
  if (s.identified === false) {
    const sin = txt(o(s.unidentified).name);
    if (sin) return sin;
  }
  return txt(it.name);
}

/** Bonificadores raciales a atributos (los `changes` de la raza): solo fórmulas numéricas. */
function racialesAtributo(raza: Obj | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  const changes = o(raza?.system).changes;
  const lista = Array.isArray(changes) ? changes : esObjeto(changes) ? Object.values(changes) : [];
  for (const c of lista) {
    const ch = o(c);
    const destino = txt(ch.target) === "ability" ? txt(ch.subTarget) : txt(ch.target);
    const v = num(ch.formula);
    if (v !== null && ATRIBUTOS.some(([k]) => k === destino)) out[destino] = (out[destino] ?? 0) + v;
  }
  return out;
}

const progresionBab = (tipo: unknown, nivel: number) =>
  tipo === "high" ? nivel : tipo === "med" ? Math.floor((nivel * 3) / 4) : tipo === "low" ? Math.floor(nivel / 2) : 0;
const progresionSalv = (tipo: unknown, nivel: number) =>
  tipo === "high" ? 2 + Math.floor(nivel / 2) : tipo === "low" ? Math.floor(nivel / 3) : 0;

export function convertirPf1(fuente: FuentePf1): Conversion {
  const avisos: string[] = [];
  const sys = o(fuente.system);
  const items = (Array.isArray(fuente.items) ? fuente.items : []).map(o);
  const deTipo = (t: string) => items.filter((i) => i.type === t);
  const abil = o(sys.abilities), attr = o(sys.attributes), det = o(sys.details), skills = o(sys.skills);

  const clases = deTipo("class").filter((c) => txt(o(c.system).subType) !== "mythic");
  const raza = deTipo("race")[0];
  const nivelClase = (c: Obj) => num(o(c.system).level) ?? 0;
  const nivelTotal = num(o(det.level).value) ?? clases.reduce((n, c) => n + nivelClase(c), 0);

  /* ---- atributos */
  const racial = racialesAtributo(raza);
  const atributos: Record<string, number> = {};
  for (const [k, nuestro] of ATRIBUTOS) {
    const a = o(abil[k]);
    const total = num(a.total);
    const base = num(a.value);
    if (total !== null) atributos[nuestro] = total;
    else if (base !== null) atributos[nuestro] = base + (racial[k] ?? 0) - (num(a.damage) ?? 0) - (num(a.drain) ?? 0) - (num(a.userPenalty) ?? 0);
  }
  const mod = (k: string) => modificador(atributos[k]) ?? 0;

  /* ---- PG */
  const hp = o(attr.hp);
  const pgMaxCalc = clases.reduce((n, c) => n + (num(o(c.system).hp) ?? 0) + (num(o(o(o(c.system).fc).hp).value) ?? 0), 0) + mod("con") * nivelTotal;
  const pgMax = num(hp.max) ?? (pgMaxCalc || null);
  const pgActual = num(hp.value) ?? (pgMax !== null && num(hp.offset) !== null ? pgMax + num(hp.offset)! : pgMax);

  /* ---- ataque base y salvaciones */
  const bab = num(o(attr.bab).total) ?? clases.reduce((n, c) => n + progresionBab(o(c.system).bab, nivelClase(c)), 0);
  const salv = o(attr.savingThrows);
  const salvacion = (k: "fort" | "ref" | "will", at: string) =>
    num(o(salv[k]).total) ??
    clases.reduce((n, c) => n + progresionSalv(o(o(o(c.system).savingThrows)[k]).value, nivelClase(c)), 0) + mod(at);

  /* ---- armadura (para CA y penalizador de habilidades si no vienen los totales) */
  const equipado = items.filter((i) => i.type === "equipment" && o(i.system).equipped === true);
  let armadura = 0, escudo = 0, maxDes: number | null = null, pen = 0;
  for (const e of equipado) {
    const s = o(e.system), ar = o(s.armor);
    const valor = (num(ar.value) ?? 0) + (num(ar.enh) ?? 0);
    const sub = txt(s.subType) || txt(s.equipmentType);
    if (sub === "shield") escudo += valor;
    else if (sub === "armor") armadura += valor;
    const md = num(ar.dex);
    if (md !== null && (sub === "armor" || sub === "shield")) maxDes = maxDes === null ? md : Math.min(maxDes, md);
    pen += Math.abs(num(ar.acp) ?? 0);
  }
  const desCA = maxDes === null ? mod("des") : Math.min(mod("des"), maxDes);
  const ac = o(attr.ac);
  const ca = num(o(ac.normal).total) ?? 10 + desCA + armadura + escudo;
  const toque = num(o(ac.touch).total) ?? 10 + desCA;
  const desprevenido = num(o(ac.flatFooted).total) ?? 10 + armadura + escudo + Math.min(0, desCA);
  const ini = num(o(attr.init).total) ?? mod("des");
  const bmc = num(o(attr.cmb).total) ?? bab + mod("fue");
  const dmc = num(o(attr.cmd).total) ?? 10 + bab + mod("fue") + mod("des");
  const tierra = o(o(attr.speed).land);
  const velocidad = num(tierra.total) ?? num(tierra.base);
  const penArmadura = num(o(attr.acp).total) ?? pen;

  /* ---- habilidades */
  const deClase = new Set<string>();
  for (const c of clases) for (const [k, v] of Object.entries(o(o(c.system).classSkills))) if (v === true) deClase.add(k);
  const habilidades: Record<string, DatosHabilidad> = {};
  const poner = (clave: string, s: Obj, pf1: string, base?: string, detalle?: string) => {
    const rangos = num(s.rank) ?? 0;
    const cs = s.cs === true || deClase.has(pf1);
    const h: DatosHabilidad = { rangos, clase: cs };
    if (base) h.base = base;
    if (detalle) h.detalle = detalle;
    // Con el total de Foundry, "otros" es lo que falta para cuadrar con él.
    const total = num(s.mod);
    const def = defHabilidad(clave, h);
    if (total !== null && def) {
      const calc = rangos + mod(def.at) + (cs && rangos > 0 ? 3 : 0) - (def.armadura ? penArmadura : 0);
      if (total !== calc) h.otros = total - calc;
    }
    habilidades[clave] = h;
  };
  for (const [pf1, nuestro] of Object.entries(HAB_PF1)) {
    const s = o(skills[pf1]);
    const subs = Object.entries(o(s.subSkills));
    const def = HABILIDADES.find((d) => d.clave === nuestro);
    if (def?.abierta && subs.length) {
      subs.forEach(([, sv], i) => {
        const ss = o(sv);
        poner(i === 0 ? nuestro : `${nuestro}-${i + 1}`, ss, pf1, i === 0 ? undefined : nuestro, txt(ss.name) || undefined);
      });
    } else if (Object.keys(s).length) {
      poner(nuestro, s, pf1);
    }
  }
  // Habilidades propias, creadas a mano en Foundry («Ligar»): con su nombre, su
  // atributo y el total de Foundry (no son del catálogo: conTotales las deja como vienen).
  Object.entries(skills).forEach(([k, v]) => {
    const s = o(v);
    const nombreHab = txt(s.name);
    if (k in HAB_PF1 || !nombreHab) return;
    const at = ATRIBUTOS.find(([en]) => en === txt(s.ability))?.[1] as Atributo | undefined;
    const rangos = num(s.rank) ?? 0;
    habilidades[claveNombre("propia", nombreHab, Object.keys(habilidades).length)] = {
      nombre: nombreHab, rangos, clase: s.cs === true, total: num(s.mod), ...(at ? { at } : {}),
    };
  });

  /* ---- conjuros aprendidos. Los lanzadores divinos que preparan (clérigo,
     druida, sacerdote de guerra…) conocen toda la lista de su clase, y hay quien
     la arrastra entera al actor (cientos de conjuros, con su descripción: la
     ficha no cabe). De esos libros solo vienen los preparados, aunque no haya
     ninguno: lo demás lo elige el jugador del catálogo (conjuros_catalogo). Los
     arcanos (libro de conjuros, fórmulas) y los espontáneos traen solo los que
     conocen: de esos, todos. */
  const libros = o(o(attr.spells).spellbooks);
  const prep = (i: Obj) => o(o(i.system).preparation);
  const preparadoDe = (i: Obj) => num(prep(i).max) ?? num(prep(i).maxAmount) ?? 0;
  const preparados = (i: Obj) => Math.max(preparadoDe(i), num(prep(i).value) ?? num(prep(i).preparedAmount) ?? 0);
  const esDeLista = (b: Obj) => txt(b.spellPreparationMode) === "prepared" && !["arcane", "alchemy"].includes(txt(b.kind));
  const soloPreparados = new Set(Object.entries(libros).filter(([, v]) => esDeLista(o(v))).map(([libro]) => libro));
  const conjuroAprendido = (i: Obj) => !soloPreparados.has(txt(o(i.system).spellbook)) || preparados(i) > 0;

  /* ---- conjuros por día (magia.libros): para preparar, lanzar y descansar en la
     app. Los espacios, los de Foundry (el actor vivo, del módulo, trae `max`); el
     JSON exportado no los trae: en los libros que preparan, lo que hay preparado
     (o `value`, si es más). Si faltan, los pone el máster en el despacho. */
  const magiaLibros: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(libros)) {
    const b = o(v);
    if (b.inUse !== true) continue;
    const tag = txt(b.class);
    const cls = clases.find((c) => txt(o(c.system).tag) === tag);
    const modo = txt(b.spellPreparationMode) || "prepared";
    const delLibro = items.filter((i) => i.type === "spell" && txt(o(i.system).spellbook) === k);
    const espacios: Record<string, number> = {};
    const gastados: Record<string, number> = {};
    for (let n = 0; n <= 9; n++) {
      const s = o(o(b.spells)[`spell${n}`]);
      const max = num(s.max);
      const valor = num(s.value);
      const hechos = delLibro.filter((i) => num(o(i.system).level) === n).reduce((t, i) => t + preparadoDe(i), 0);
      const e = max ?? (modo === "prepared" ? Math.max(valor ?? 0, hechos) : null);
      if (e) espacios[n] = e;
      if (max !== null && valor !== null && modo !== "prepared" && n > 0 && max > valor) gastados[n] = max - valor;
    }
    magiaLibros[k] = {
      clase: tag, nombre: cls ? txt(cls.name) : tag, tipo: txt(b.kind), modo, lista: esDeLista(b), espacios,
      ...(Object.keys(gastados).length ? { gastados } : {}),
    };
  }

  /* ---- listas: dotes, rasgos, raciales, conjuros */
  const lista = (prefijo: string, filtro: (i: Obj) => boolean, extra?: (i: Obj) => Partial<Item>) => {
    const out: Record<string, Item> = {};
    items.filter(filtro).forEach((it, i) => {
      const texto = textoPlano(o(o(it.system).description).value);
      out[claveDe(prefijo, it._id, i)] = { nombre: txt(it.name), ...(texto ? { texto } : {}), origen: "foundry", orden: i, ...extra?.(it) };
    });
    return out;
  };
  const subtipo = (i: Obj) => txt(o(i.system).subType) || "feat";
  const dotes = lista("dote", (i) => i.type === "feat" && subtipo(i) === "feat");
  const rasgos = lista("rasgo", (i) => i.type === "feat" && ["classFeat", "trait", "misc"].includes(subtipo(i)));
  let raciales = lista("racial", (i) => i.type === "feat" && subtipo(i) === "racial");
  // Sin rasgos raciales como objetos (lo normal en pf1): los de la descripción de la raza.
  if (!Object.keys(raciales).length && raza) {
    raciales = Object.fromEntries(racialesDeRaza(o(o(raza.system).description).value).map((r, i) => [
      claveNombre("racial", r.nombre, i),
      { nombre: r.nombre, ...(r.texto ? { texto: r.texto } : {}), origen: "foundry", orden: i } satisfies Item,
    ]));
  }
  const conjuros = lista("conjuro", (i) => i.type === "spell" && conjuroAprendido(i), (i) => {
    const nv = num(o(i.system).level);
    const libro = txt(o(i.system).spellbook);
    const veces = preparadoDe(i) || preparados(i);
    const quedan = num(prep(i).value);
    const lanzados = nv && veces && quedan !== null ? Math.max(0, veces - quedan) : 0;
    // Del compendio del que salió: para buscarlo en el catálogo y para que el módulo lo cree.
    const uuid = txt(o(i._stats).compendiumSource) || txt(o(o(i.flags).core).sourceId);
    return {
      ...(nv === null ? {} : { nivel: nv }),
      ...(libro ? { libro } : {}),
      ...(uuid.startsWith("Compendium.") ? { uuid } : {}),
      ...(txt(i._id) ? { fid: txt(i._id) } : {}),
      ...(veces > 0 ? { preparado: veces } : {}),
      ...(lanzados > 0 ? { lanzados } : {}),
    };
  });
  const sinTraer = items.filter((i) => i.type === "spell").length - Object.keys(conjuros).length;
  if (sinTraer > 0) avisos.push(`De la lista de conjuros de su clase solo se traen los preparados (${Object.keys(conjuros).length}); los otros ${sinTraer} se quedan en Foundry.`);

  /* ---- objetos (al petate), con lo que haya dentro de los contenedores */
  const objetos: ObjetoFoundry[] = [];
  const meter = (it: Obj, id: string, dentro?: string) => {
    const nombre = nombreObjeto(it);
    if (!nombre) return;
    const s = o(it.system);
    // Un documento del Codex HDA (el objeto lleva el journalId de su diario).
    const codex = txt(o(o(it.flags)["sistema-informacion-biblioteca"]).journalId);
    objetos.push({
      id, item: nombre, cantidad: Math.max(1, Math.round(num(s.quantity) ?? 1)),
      notas: s.equipped === true ? "equipado" : null, ...(dentro ? { dentro } : {}),
      ...(/^[A-Za-z0-9]{1,40}$/.test(codex) ? { codex } : {}),
    });
  };
  items.filter((i) => TIPOS_OBJETO.has(txt(i.type))).forEach((it, i) => {
    const id = txt(it._id) || `sin-id-${i + 1}`;
    meter(it, id);
    if (it.type === "container") {
      Object.entries(o(o(it.system).items)).forEach(([cid, c], j) => meter(o(c), `${id}.${txt(o(c)._id) || cid || j}`, id));
    }
  });

  /* ---- oro (en po): monedas normales + las sin peso */
  const monedas = (c: unknown) => {
    const m = o(c);
    return (num(m.pp) ?? 0) * 10 + (num(m.gp) ?? 0) + (num(m.sp) ?? 0) / 10 + (num(m.cp) ?? 0) / 100;
  };
  const oro = esObjeto(sys.currency) || esObjeto(sys.altCurrency) ? Math.round((monedas(sys.currency) + monedas(sys.altCurrency)) * 100) / 100 : null;

  /* ---- identidad */
  const nombre = txt(fuente.name);
  const nombreClase = clases.map((c) => `${txt(c.name)} ${nivelClase(c)}`.trim()).join(" / ");
  const alin = txt(det.alignment).toLowerCase();

  if (!Object.keys(sys).length) avisos.push("El fichero no trae datos de sistema: ¿es un actor de Foundry?");
  // Sin clases, el ataque base y las salvaciones salen de los totales de Foundry (el módulo los trae; el fichero, no).
  const totalesDeFoundry = num(o(attr.bab).total) !== null && (["fort", "ref", "will"] as const).every((k) => num(o(salv[k]).total) !== null);
  if (!clases.length && !totalesDeFoundry) avisos.push("No hay clases: el ataque base y las salvaciones salen a 0.");
  else if (!clases.length && bab === 0) avisos.push("No tiene clases ni DG raciales en Foundry: el ataque base sale a 0, como allí.");
  if (fuente.type && fuente.type !== "character") avisos.push(`El actor es de tipo «${fuente.type}», no un personaje.`);

  const ficha: Record<string, unknown> = {
    nombre,
    raza: txt(raza?.name),
    clase: nombreClase,
    nivel: nivelTotal || 1,
    alineamiento: ALINEAMIENTOS[alin] ?? txt(det.alignment),
    deidad: txt(det.deity),
    pg: { max: pgMax ?? 0, actual: pgActual ?? pgMax ?? 0 },
    atributos,
    combate: { ca, toque, desprevenido, ini, bab, bmc, dmc, velocidad: velocidad === null ? "" : `${velocidad} pies` },
    salvaciones: { fort: salvacion("fort", "con"), ref: salvacion("ref", "des"), vol: salvacion("will", "sab") },
    habilidades,
    raciales,
    rasgos,
    dotes,
    conjuros,
    ...(Object.keys(magiaLibros).length ? { magia: { libros: magiaLibros } } : {}),
    [PENALIZADOR]: penArmadura,
    // Versión del conversor (clave oculta): con 2 o más ya trae las habilidades propias,
    // y fusionar_ficha_foundry deja de conservar las viejas. Con 3, los conjuros por día.
    conversor: 3,
  };
  const bio = textoConFormato(o(det.biography).value);
  if (bio) ficha.trasfondo = bio;

  return { nombre, ficha: conTotales(caber(ficha, avisos)), oro, objetos, avisos };
}

/** Lo que admite el servidor (importar_foundry y foundry_subir rechazan más de
    300 000 bytes), con margen. */
const MAX_BYTES = 250_000;
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** Último recurso si la ficha no cabe: se acortan las descripciones, primero las
    de los conjuros y luego las de rasgos y dotes. Lo normal es que no haga falta
    (la lista entera de conjuros de la clase ya no viene). */
function caber(ficha: Record<string, unknown>, avisos: string[]): Record<string, unknown> {
  if (bytes(ficha) <= MAX_BYTES) return ficha;
  const acortar = (clave: string, max: number) => {
    const lista = o(ficha[clave]);
    ficha[clave] = Object.fromEntries(Object.entries(lista).map(([k, v]) => {
      const it = { ...o(v) };
      const t = txt(it.texto);
      if (max === 0) delete it.texto;
      else if (t.length > max) it.texto = `${t.slice(0, max - 1)}…`;
      return [k, it];
    }));
  };
  const pasos: [string, number][] = [["conjuros", 1500], ["conjuros", 400], ["conjuros", 0], ["rasgos", 1500], ["dotes", 1500], ["raciales", 1500], ["rasgos", 300], ["dotes", 300]];
  for (const [clave, max] of pasos) {
    acortar(clave, max);
    if (bytes(ficha) <= MAX_BYTES) break;
  }
  avisos.push("La ficha era demasiado grande: se han acortado las descripciones de los conjuros (y quizá de rasgos y dotes).");
  return ficha;
}

/** Lee el texto de un fichero exportado. Lanza un error legible si no lo es. */
export function leerExportacion(texto: string): FuentePf1 {
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new Error("Ese fichero no es un JSON.");
  }
  if (!esObjeto(datos) || !esObjeto(datos.system)) throw new Error("No parece un actor exportado de Foundry (falta «system»).");
  return datos as FuentePf1;
}
