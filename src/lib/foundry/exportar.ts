/* =============================================================================
   Ficha de la app → actor de Foundry (sistema pf1 11, Foundry 12), para
   cargarlo con «Importar datos» (clic derecho en el actor → Import Data).

   Es el camino de vuelta de pf1.ts, con los nombres de datos de pf1 11.11
   (public/template.json): atributos, PG (como `offset`), rangos de las
   habilidades, clases con su dado, ataque base, salvaciones, habilidades de
   clase y magia, raza, dotes, rasgos, conjuros, monedas y el petate (con lo
   que va dentro de cada contenedor).

   Foundry recalcula CA, ataque y salvaciones con las clases y los objetos.
   Lo que en pf1 serían «cambios» (bonificadores de raza, de rasgos y de
   objetos mágicos) no viaja: va como texto en las notas del actor. Las armas,
   sin sus ataques. Lo que no cuadra sale en `avisos`.

   Se carga aparte (import dinámico): lleva los datos de reglas.
   ============================================================================= */
import type { FichaDatos, ItemPetate, Petate } from "../api";
import { bloques, enLinea, type Linea, type Trozo } from "../discordmd";
import { copiasDe, esObjeto, HABILIDADES, modificador, ordenados, type Atributo, type DatosHabilidad, type Item } from "../ficha";
import { clasesDe, type Clase, type ListaConjuros } from "../reglas/clases";
import { ARMADURAS, ARMAS, MARAVILLOSOS, MUNDANOS, POCIONES } from "../reglas/equipo";
import { razaDe } from "../reglas/razas";
import { ALINEAMIENTOS, HAB_PF1 } from "./pf1";

type Obj = Record<string, unknown>;
export type Exportacion = { nombre: string; archivo: string; actor: Obj; avisos: string[] };

const AT_PF1: Record<Atributo, string> = { fue: "str", des: "dex", con: "con", int: "int", sab: "wis", car: "cha" };
/** Clave de la ficha → clave de habilidad de pf1. */
const PF1_DE: Record<string, string> = Object.fromEntries(Object.entries(HAB_PF1).map(([pf1, nuestra]) => [nuestra, pf1]));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const obj = (v: unknown): Obj => (esObjeto(v) ? v : {});
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const conSigno = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

/** Id de documento de Foundry: 16 letras y cifras. */
export function idFoundry(): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => abc[b % abc.length]).join("");
}

/* ------------------------------------------------------------------ HTML -- */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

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

/** El texto con formato de la app (el de Discord: el trasfondo) → HTML de Foundry. */
export const conFormatoAHtml = (t: string) => bloques(t).map(bloque).join("");

/* ---------------------------------------------------------- habilidades -- */
type Pendiente = string;

function habilidades(f: FichaDatos, pendientes: Pendiente[]): Obj {
  const hab = obj(f.habilidades) as Record<string, DatosHabilidad>;
  const out: Obj = {};
  const extra = (nombre: string, h: DatosHabilidad | undefined) => {
    for (const [v, de] of [[h?.raza, "raza"], [h?.rasgo, "rasgo"], [h?.otros, "otros"]] as const) {
      if (typeof v === "number" && v) pendientes.push(`${nombre} ${conSigno(v)} (${de})`);
    }
  };
  for (const def of HABILIDADES) {
    const pf = PF1_DE[def.clave];
    if (!pf) continue;
    const base = { ability: AT_PF1[def.at], rt: !!def.entrenada, acp: !!def.armadura };
    if (def.abierta) {
      // Artesanía, Interpretar y Profesión: cada una (y sus copias) es una sub-habilidad de pf1.
      const subs: Obj = {};
      [def.clave, ...copiasDe(def.clave, hab)].forEach((k, i) => {
        const h = hab[k];
        if (!esObjeto(h) || !(h.rangos || h.detalle)) return;
        const nombre = txt(h.detalle) || def.nombre;
        subs[`${pf}${i + 1}`] = { ...base, name: nombre, rank: num(h.rangos) ?? 0 };
        extra(`${def.nombre} (${nombre})`, h);
      });
      out[pf] = { ...base, rank: 0, ...(Object.keys(subs).length ? { subSkills: subs } : {}) };
    } else {
      out[pf] = { ...base, rank: num(hab[def.clave]?.rangos) ?? 0 };
      extra(def.nombre, hab[def.clave]);
    }
  }
  // Las propias (creadas a mano en Foundry, «Ligar»): con su nombre y su atributo.
  for (const [k, h] of Object.entries(hab)) {
    if (!k.startsWith("propia-") || !esObjeto(h) || !txt(h.nombre)) continue;
    let clave = k.slice(7).replace(/[^a-z0-9]/g, "").slice(0, 20) || "propia";
    while (clave in out) clave += "1";
    out[clave] = { name: txt(h.nombre), ability: AT_PF1[h.at ?? "int"], rank: num(h.rangos) ?? 0, rt: false, acp: false, custom: true };
  }
  return out;
}

/* --------------------------------------------------------------- clases -- */
const ARCANAS = new Set<ListaConjuros>(["ar", "br", "bj", "su", "sa"]);
type Lanzador = { tag: string; nombre: string; ability: string; casterType: string; modo: string; arcana: boolean; trucos: boolean };

/** Lo que pf1 llama `casting` en la clase (y el libro de conjuros del actor). */
function magiaDe(c: Clase): Lanzador | null {
  const m = c.magia;
  if (!m) return null;
  const ultima = m.porDia[m.porDia.length - 1] ?? [];
  const maximo = ultima.reduce<number>((x, n, i) => (n === null || n === undefined ? x : i), 0);
  return {
    tag: c.ingles.toLowerCase().replace(/[^a-z]/g, ""),
    nombre: c.nombre,
    ability: AT_PF1[m.atributo],
    casterType: maximo >= 9 ? "high" : maximo >= 5 ? "med" : "low",
    modo: m.preparados ? "hybrid" : m.conocidos ? "spontaneous" : "prepared",
    arcana: ARCANAS.has(m.lista),
    trucos: ultima[0] !== null && ultima[0] !== undefined,
  };
}

const camello = (s: string) => norm(s).replace(/[^a-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : "")) || "clase";

function clases(f: FichaDatos, avisos: string[], lanzadores: Lanzador[]): Obj[] {
  const ts = clasesDe(f.clase, f.nivel);
  if (!ts.length) {
    avisos.push("La ficha no tiene clase: en Foundry saldrá sin nivel, ataque base ni salvaciones.");
    return [];
  }
  const total = ts.reduce((s, t) => s + t.nivel, 0);
  const con = modificador(obj(f.atributos).con) ?? 0;
  // PG de cada clase sin la Con (pf1 la suma aparte): el dado al máximo en el nivel 1 y la media
  // después. Si la ficha dice otros PG máximos, la diferencia va a la primera clase.
  const media = (dg: number) => dg / 2 + 1;
  const pgs = ts.map((t, i) => {
    const dg = t.clase?.dg ?? 8;
    return i === 0 ? dg + (t.nivel - 1) * media(dg) : t.nivel * media(dg);
  });
  const max = num(obj(f.pg).max);
  if (max !== null) pgs[0] = Math.max(1, pgs[0] + max - (pgs.reduce((s, x) => s + x, 0) + con * total));

  return ts.map((t, i) => {
    const nombre = t.texto.replace(/\s*\d+\s*$/, "").trim() || t.clase?.nombre || "Clase";
    const c = t.clase;
    const comun = { subType: "base", level: t.nivel, hp: pgs[i], fc: { hp: { value: 0 }, skill: { value: 0 }, alt: { value: 0, notes: "" } } };
    if (!c) {
      avisos.push(`«${nombre}» no está en las reglas de la app: va como clase de nivel ${t.nivel}, con d8 y sin ataque base, salvaciones ni habilidades de clase. En Foundry, cámbiala por la del compendio.`);
      return { _id: idFoundry(), name: nombre, type: "class", system: { ...comun, tag: camello(nombre), hd: 8, bab: "low", skillsPerLevel: 2 } };
    }
    const salv = (s: "fort" | "ref" | "vol") => ({ value: c.buenas.includes(s) ? "high" : "low" });
    const mg = magiaDe(c);
    if (mg) lanzadores.push(mg);
    return {
      _id: idFoundry(),
      name: nombre,
      type: "class",
      system: {
        ...comun,
        tag: c.ingles.toLowerCase().replace(/[^a-z]/g, ""),
        hd: c.dg,
        bab: c.ataque === "alto" ? "high" : c.ataque === "medio" ? "med" : "low",
        skillsPerLevel: c.rangos,
        savingThrows: { fort: salv("fort"), ref: salv("ref"), will: salv("vol") },
        classSkills: Object.fromEntries(c.habilidades.flatMap((k) => (PF1_DE[k] ? [[PF1_DE[k], true]] : []))),
        ...(mg ? { casting: { type: mg.modo, progression: mg.casterType, ability: mg.ability, spells: c.magia?.lista === "al" ? "alchemy" : mg.arcana ? "arcane" : "divine", cantrips: mg.trucos, domain: c.magia?.extra && c.magia.lista === "cl" ? 1 : 0 } } : {}),
        description: { value: parrafos(c.rol) },
      },
    };
  });
}

/* --------------------------------------------------- dotes, rasgos, magia -- */
const ESCUELAS: [RegExp, string][] = [
  [/abjuracion/, "abj"], [/adivinacion/, "div"], [/conjuracion/, "con"], [/encantamiento/, "enc"],
  [/evocacion/, "evo"], [/ilusion/, "ill"], [/nigromancia/, "nec"], [/transmutacion/, "trs"], [/universal/, "uni"],
];

const lista = (f: FichaDatos, clave: string) => ordenados(f[clave]).filter(([, it]) => txt(it.nombre));

function dotes(f: FichaDatos): Obj[] {
  const feat = (it: Item, subType: string) => ({
    _id: idFoundry(), name: txt(it.nombre), type: "feat",
    system: { subType, abilityType: "na", description: { value: parrafos(txt(it.texto)) } },
  });
  return [
    ...lista(f, "raciales").map(([, it]) => feat(it, "racial")),
    ...lista(f, "rasgos").map(([, it]) => feat(it, "classFeat")),
    ...lista(f, "dotes").map(([, it]) => feat(it, "feat")),
  ];
}

function conjuros(f: FichaDatos): Obj[] {
  // «Conjuros al día» (los pone el asistente) no es un conjuro: en Foundry lo cuenta el libro.
  return lista(f, "conjuros").filter(([k, it]) => it.origen !== "clase" && !k.startsWith("clase-por-dia")).map(([, it]) => {
    const texto = txt(it.texto);
    const nivel = num(it.nivel) ?? Number(/\bnivel (\d)/i.exec(texto)?.[1] ?? 1);
    const escuela = ESCUELAS.find(([re]) => re.test(norm(texto)))?.[1] ?? "";
    return {
      _id: idFoundry(), name: txt(it.nombre), type: "spell",
      system: { level: nivel, school: escuela, spellbook: "primary", description: { value: parrafos(texto) } },
    };
  });
}

/* -------------------------------------------------------------- petate -- */
const ARMADURA: Record<string, string> = { ligera: "lightArmor", intermedia: "mediumArmor", pesada: "heavyArmor" };
const COMPETENCIA: Record<string, string> = { sencilla: "simple", marcial: "martial", exótica: "exotic" };
const USO: Record<string, string> = { ligera: "light", "una mano": "1h", "dos manos": "2h", distancia: "ranged" };
const RANURAS: Record<string, string> = {
  cabeza: "head", cinturon: "belt", cuello: "neck", hombros: "shoulders", manos: "hands",
  munecas: "wrists", ojos: "eyes", pecho: "chest", pies: "feet",
};

/** Las formas del nombre con que buscarlo en el catálogo: tal cual, sin el «(20)» del lote y sin «+1»,
    «de gran calidad» ni paréntesis (y «Armadura de cuero» → «De cuero», como en el Manual). */
function formas(nombre: string): string[] {
  const sinLote = nombre.replace(/\s*\(\d+[^)]*\)\s*$/, "");
  const base = sinLote.replace(/\s*\+\d.*$/, "").replace(/\s+de gran calidad$/i, "").replace(/\s*\([^)]*\)\s*$/, "");
  return [...new Set([nombre, sinLote, base, base.replace(/^armadura\s+/i, "")].map(norm))];
}

function objeto(it: ItemPetate, armas: { n: number }): Obj {
  const notas = txt(it.notas);
  const equipado = /^equipad[oa]\b/i.test(notas);
  const resto = notas.replace(/^equipad[oa]\s*(·\s*)?/i, "").trim();
  // El catálogo apunta el nombre inglés al final de las notas: «… · 150 po (Chainmail)».
  const ingles = /\(([^()]+)\)\s*$/.exec(resto)?.[1];
  const nombres = formas(it.item);
  const buscar = <T extends { nombre: string; ingles: string }>(xs: T[]) =>
    xs.find((x) => nombres.includes(norm(x.nombre))) ?? (ingles ? xs.find((x) => norm(x.ingles) === norm(ingles)) : undefined);
  const mejora = Number(/\+(\d)/.exec(it.item)?.[1] ?? 0);
  const gc = mejora > 0 || /gran calidad/i.test(it.item);
  const cantidad = Math.max(1, it.cantidad);
  const base = { quantity: cantidad, equipped: equipado, carried: true, identified: true, description: { value: parrafos(resto) } };
  const hacer = (type: string, system: Obj, name = it.item) => ({ _id: idFoundry(), name, type, system: { ...base, ...system } });

  const ar = buscar(ARMADURAS);
  if (ar) {
    const escudo = ar.clase === "escudo";
    const sub = escudo
      ? /buckler/i.test(ar.ingles) ? "other" : /tower/i.test(ar.ingles) ? "towerShield" : /heavy/i.test(ar.ingles) ? "heavyShield" : "lightShield"
      : ARMADURA[ar.clase];
    return hacer("equipment", {
      subType: escudo ? "shield" : "armor", equipmentSubtype: sub, slot: escudo ? "shield" : "armor",
      armor: { value: ar.bono, dex: ar.desMax, acp: Math.abs(ar.penal), enh: mejora },
      spellFailure: ar.fallo, weight: { value: ar.peso }, price: ar.precio, masterwork: gc,
    });
  }
  const arma = buscar(ARMAS);
  if (arma?.uso === "munición") {
    // «Flechas (20)»: en Foundry, 20 flechas.
    const lote = Number(/\((\d+)/.exec(arma.nombre)?.[1] ?? 1);
    return hacer("loot", { subType: "misc", quantity: cantidad * lote, weight: { value: arma.peso / lote }, price: arma.precio / lote }, it.item.replace(/\s*\(\d+[^)]*\)\s*$/, ""));
  }
  if (arma) {
    armas.n++;
    return hacer("weapon", {
      subType: COMPETENCIA[arma.competencia] ?? "simple",
      weaponSubtype: USO[arma.uso] ?? "1h",
      weight: { value: arma.peso }, price: arma.precio, masterwork: gc, enh: mejora,
    });
  }
  const mar = buscar(MARAVILLOSOS);
  if (mar) return hacer("equipment", { subType: "wondrous", slot: RANURAS[norm(mar.ranura)] ?? "slotless", price: mar.precio, cl: mar.nl });
  const poc = buscar(POCIONES);
  if (poc) return hacer("consumable", { subType: "potion", price: poc.precio, cl: poc.nl });
  const mun = buscar(MUNDANOS);
  if (mun) return hacer("loot", { subType: "misc", weight: { value: mun.peso }, price: mun.precio });
  return hacer("loot", { subType: "misc" });
}

/** El petate: cada objeto suelto, y los contenedores con lo suyo dentro (system.items, por id). */
function inventario(p: Petate, avisos: string[]): Obj[] {
  const ids = new Set(p.items.map((i) => i.id));
  const hijos = new Map<number | null, ItemPetate[]>();
  for (const it of p.items) {
    const padre = it.dentro_de !== null && ids.has(it.dentro_de) ? it.dentro_de : null;
    hijos.set(padre, [...(hijos.get(padre) ?? []), it]);
  }
  const armas = { n: 0 };
  const hacer = (it: ItemPetate, vistos: Set<number>): Obj => {
    const d = objeto(it, armas);
    const dentro = (hijos.get(it.id) ?? []).filter((h) => !vistos.has(h.id));
    if (!dentro.length) return d;
    // Lo que no es de contenedor (tipo de armadura, ranura…) fuera.
    const sistema = { ...obj(d.system) };
    for (const k of ["subType", "equipmentSubtype", "slot", "armor"]) delete sistema[k];
    const otros = new Set([...vistos, it.id]);
    const items = Object.fromEntries(dentro.map((h) => { const x = hacer(h, otros); return [x._id as string, x]; }));
    return { ...d, type: "container", system: { ...sistema, items } };
  };
  const out = (hijos.get(null) ?? []).map((it) => hacer(it, new Set([it.id])));
  if (armas.n) avisos.push(`${armas.n === 1 ? "El arma va" : `Las ${armas.n} armas van`} sin ataques (en pf1 son «acciones»): en Foundry, cámbialas por las del compendio o añádeles el ataque.`);
  return out;
}

/* --------------------------------------------------------------- actor -- */
const ABREVIADOS: Record<string, string> = { lb: "lg", nb: "ng", cb: "cg", ln: "ln", n: "tn", cn: "cn", lm: "le", nm: "ne", cm: "ce" };

function alineamiento(t: string, avisos: string[]): string {
  const n = norm(t);
  if (!n) return "tn";
  const codigo = Object.entries(ALINEAMIENTOS).find(([, v]) => norm(v) === n)?.[0] ?? ABREVIADOS[n.replace(/[^a-z]/g, "")] ?? (n in ALINEAMIENTOS ? n : null);
  if (codigo) return codigo === "n" ? "tn" : codigo;
  avisos.push(`El alineamiento «${t}» no es uno de los nueve: va como Neutral.`);
  return "tn";
}

const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "personaje";

/** La ficha (y el petate) como actor de pf1, listo para «Importar datos» en Foundry. */
export function exportarPf1(f: FichaDatos, petate: Petate | null, hoy = new Date()): Exportacion {
  const avisos: string[] = [];
  const pendientes: Pendiente[] = [];
  const nombre = txt(f.nombre) || "Personaje";
  const at = obj(f.atributos);
  const abilities = Object.fromEntries((Object.keys(AT_PF1) as Atributo[]).map((a) => [
    AT_PF1[a], { value: num(at[a]) ?? 10, damage: 0, drain: 0, userPenalty: 0 },
  ]));

  const lanzadores: Lanzador[] = [];
  const deClase = clases(f, avisos, lanzadores);
  const hechizos = conjuros(f);
  const libros = ["primary", "secondary", "tertiary"];
  const spellbooks: Record<string, Obj> = Object.fromEntries(lanzadores.slice(0, 3).map((l, i) => [libros[i], {
    inUse: true, name: l.nombre, class: l.tag, ability: l.ability, casterType: l.casterType,
    spellPreparationMode: l.modo, arcaneSpellFailure: l.arcana, hasCantrips: l.trucos, psychic: false,
  }]));
  if (hechizos.length && !lanzadores.length) spellbooks.primary = { inUse: true, name: "Conjuros" };
  if (lanzadores.length > 1 && hechizos.length) avisos.push(`Los conjuros van todos al libro de ${lanzadores[0].nombre.toLowerCase()}: en Foundry, pasa a su libro los de ${lanzadores.slice(1).map((l) => l.nombre.toLowerCase()).join(" y ")}.`);

  const rz = razaDe(f.raza);
  const tamano = rz?.tamano === "P" ? "sm" : "med";
  const raza = txt(f.raza)
    ? [{ _id: idFoundry(), name: txt(f.raza), type: "race", system: { size: tamano, description: { value: rz ? parrafos(rz.rol) : "" } } }]
    : [];

  const pg = obj(f.pg);
  const max = num(pg.max);
  const actual = num(pg.actual);
  const velocidad = Number(/(\d+)/.exec(txt(obj(f.combate).velocidad))?.[1] ?? 30);
  const skills = habilidades(f, pendientes);
  const items = [...deClase, ...raza, ...dotes(f), ...hechizos, ...(petate ? inventario(petate, avisos) : [])];

  // Lo que la app sabe y Foundry calculará por su cuenta (o no lleva): para comprobarlo al cargarlo.
  const co = obj(f.combate), sv = obj(f.salvaciones);
  const n = (v: unknown, signo = false) => (num(v) === null ? "?" : signo ? conSigno(num(v)!) : String(v));
  const fecha = hoy.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
  const notas = [
    `<p>Exportado de la Hermandad del Alba el ${esc(fecha)}.</p>`,
    `<p>En la app: CA ${n(co.ca)} (toque ${n(co.toque)}, desprevenido ${n(co.desprevenido)}) · ataque base ${n(co.bab, true)} · Fort ${n(sv.fort, true)}, Ref ${n(sv.ref, true)}, Vol ${n(sv.vol, true)} · iniciativa ${n(co.ini, true)} · BMC ${n(co.bmc, true)} · DMC ${n(co.dmc)} · PG ${n(actual)}/${n(max)}.</p>`,
    "<p>Los atributos ya llevan sumados los modificadores raciales: la raza va sin ellos.</p>",
    pendientes.length ? `<p>Bonificadores de habilidad que no viajan (en Foundry, como cambios): ${esc(pendientes.join(", "))}.</p>` : "",
  ].join("");
  if (pendientes.length) avisos.push(`${pendientes.length === 1 ? "Un bonificador de habilidad no viaja" : `${pendientes.length} bonificadores de habilidad no viajan`} (raciales, de rasgos u otros): están en las notas del actor.`);

  const oro = petate?.oro ?? 0;
  const cobre = Math.round(oro * 100);
  const actor: Obj = {
    name: nombre,
    type: "character",
    system: {
      abilities,
      attributes: {
        hp: { offset: max !== null && actual !== null ? actual - max : 0, temp: 0, nonlethal: 0 },
        speed: { land: { base: velocidad } },
        ...(Object.keys(spellbooks).length ? { spells: { spellbooks } } : {}),
      },
      details: {
        alignment: alineamiento(txt(f.alineamiento), avisos),
        deity: txt(f.deidad),
        biography: { value: conFormatoAHtml(txt(f.trasfondo)) },
        notes: { value: notas },
      },
      traits: { size: tamano },
      skills,
      currency: { pp: 0, gp: Math.floor(cobre / 100), sp: Math.floor((cobre % 100) / 10), cp: cobre % 10 },
    },
    items,
  };
  return { nombre, archivo: `${slug(nombre)}-foundry.json`, actor, avisos };
}
