/* =============================================================================
   Objetos que se crean en la app → datos de objeto de pf1, copiados de los
   compendios con todas sus estadísticas (y sus cambios: la capa de resistencia
   +1 da +1 a las salvaciones, la armadura su CA…).

   Se busca, por orden:
     1. por el nombre español (el de Babele) tal cual o sin «+1», «de gran
        calidad», «(20)» ni lo que va entre paréntesis al final;
     2. por el nombre inglés del Manual básico (el que pone el catálogo de la
        app) y sus variantes: «Leather» → «Leather Armor», «Arrows» → «Arrow»,
        «Lantern, hooded» → «Hooded lantern», «Backpack» → «Backpack, common»…;
     3. pociones y aceites: el conjuro (en pf1.spells) convertido en poción con
        ItemSpellPF.toConsumable, al nivel de lanzador del catálogo.
   Si no aparece, un objeto genérico (loot) con su nombre.
   ============================================================================= */

type Obj = Record<string, any>;
type Entrada = { pack: any; e: any; es: string; en: string };

// Primero los compendios de pf1 con objetos; luego cualquier otro de objetos (módulos).
const PACKS = ["pf1.weapons-and-ammo", "pf1.armors-and-shields", "pf1.items"];

export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

let indice: Promise<Entrada[]> | null = null;
/** Todos los objetos de los compendios (sin conjuros, dotes ni clases), en orden de preferencia. */
function entradas(): Promise<Entrada[]> {
  indice ??= (async () => {
    const packs = [
      ...PACKS.map((id) => game.packs.get(id)).filter(Boolean),
      ...game.packs.filter((p: any) => p.documentName === "Item" && !PACKS.includes(p.collection)),
    ];
    const out: Entrada[] = [];
    for (const pack of packs) {
      const ix = await pack.getIndex({ fields: ["flags.babele.originalName", "type"] });
      for (const e of ix) {
        if (!["weapon", "equipment", "consumable", "loot", "container"].includes(e.type)) continue;
        out.push({ pack, e, es: norm(e.name), en: norm(e.flags?.babele?.originalName ?? e.originalName ?? e.name) });
      }
    }
    return out;
  })();
  return indice;
}

/** Las formas en que pf1 puede llamar en inglés a un objeto del Manual básico. */
export function inglesPosibles(ingles: string): string[] {
  const s = ingles.replace(/\s*\(\d+[^)]*\)\s*$/, "").trim();
  const xs = [s, `${s} Armor`, s.replace(/s$/i, ""), s.replace(/^(\w+)s\b/i, "$1"), `${s}, common`];
  const coma = /^([^,]+),\s*(.+)$/.exec(s);
  if (coma) xs.push(`${coma[2]} ${coma[1]}`, `${coma[1]} (${coma[2]})`, coma[1]);
  return [...new Set(xs.map(norm))];
}

/** Las formas del nombre español: tal cual (o sin el «(20)» de un lote) y la base, sin «+1»,
    «de gran calidad» ni paréntesis finales. */
export function espanolPosibles(nombre: string): { enteros: string[]; base: string } {
  const sinCant = nombre.replace(/\s*\(\d+[^)]*\)\s*$/, "");
  const base = sinCant.replace(/\s*\+\d.*$/, "").replace(/\s+de gran calidad$/i, "").replace(/\s*\([^)]*\)\s*$/, "");
  return { enteros: [...new Set([nombre, sinCant].map(norm))], base: norm(base) };
}

async function deCompendio(x: Entrada): Promise<Obj> {
  const doc = await x.pack.getDocument(x.e._id);
  return game.items.fromCompendium(doc);
}

/** Una poción o aceite: el conjuro del compendio convertido en poción. */
async function pocion(nombre: string, ingles: string | null | undefined, notas: string | null | undefined): Promise<Obj | null> {
  const esPocion = /^(poci[oó]n|aceite) de /i.test(nombre) || /^(potion|oil) of /i.test(ingles ?? "");
  // toConsumable usa this: se llama sobre la clase, no suelta.
  const Conjuro = (globalThis as any).pf1?.documents?.item?.ItemSpellPF;
  const pack = game.packs.get("pf1.spells");
  if (!esPocion || typeof Conjuro?.toConsumable !== "function" || !pack) return null;
  const limpio = (s: string) => norm(s.replace(/^(poci[oó]n|aceite|potion|oil) (de|of) /i, "").replace(/\s*\+?\d+$/, ""));
  const en = ingles ? limpio(ingles) : null;
  const es = limpio(nombre);
  const ix = await pack.getIndex({ fields: ["flags.babele.originalName"] });
  const hit = (en ? ix.find((e: any) => norm(e.flags?.babele?.originalName ?? e.originalName ?? "") === en) : undefined)
    ?? ix.find((e: any) => norm(e.name) === es);
  if (!hit) return null;
  const conjuro = await pack.getDocument(hit._id);
  const datos: Obj = await Conjuro.toConsumable(conjuro.toObject(), "potion");
  // El nivel de lanzador del catálogo («NL 6» en las notas), si lo dice.
  const nl = /\bNL (\d+)/.exec(notas ?? "");
  if (nl && datos.system) datos.system.cl = Number(nl[1]);
  return datos;
}

/** `magico`: el objeto del compendio ya trae su «+N» (capa de resistencia +1): no se le suma otro. */
export type Encontrado = { datos: Obj; de: string; magico: boolean };

/** Busca el objeto; null si no está en ningún compendio. */
export async function buscarObjeto(nombre: string, ingles?: string | null, notas?: string | null): Promise<Encontrado | null> {
  const todas = await entradas();
  const es = espanolPosibles(nombre);
  // Primero el nombre español entero; luego el inglés; al final el español sin «+1» ni paréntesis.
  const intentos: [string, "es" | "en"][] = [
    ...es.enteros.map((n): [string, "es"] => [n, "es"]),
    ...(ingles ? inglesPosibles(ingles) : []).map((n): [string, "en"] => [n, "en"]),
    [es.base, "es"],
  ];
  for (const [n, lengua] of intentos) {
    const x = todas.find((t) => t[lengua] === n);
    if (x) return { datos: await deCompendio(x), de: `${x.pack.collection} «${x.e.name}»`, magico: /\+\d/.test(`${x.e.name} ${x.en}`) };
  }
  const p = await pocion(nombre, ingles, notas);
  if (p) return { datos: p, de: "pf1.spells (poción)", magico: false };
  return null;
}

/** Los datos del objeto a crear en el actor, con el nombre y la cantidad de la app. */
export async function datosDeObjeto(nombre: string, cantidad: number, ingles?: string | null, notas?: string | null): Promise<{ datos: Obj; de: string | null }> {
  const hallado = await buscarObjeto(nombre, ingles, notas);
  const datos: Obj = hallado?.datos ?? { name: nombre, type: "loot", system: { subType: "misc" } };
  // «Flechas (20)»: en Foundry, 20 flechas.
  const lote = hallado ? /\((\d+)\)\s*$/.exec(nombre) : null;
  datos.name = lote ? nombre.replace(/\s*\(\d+\)\s*$/, "") : nombre;
  datos.system = { ...(datos.system ?? {}), quantity: Math.max(1, cantidad) * (lote ? Number(lote[1]) : 1) };
  // «+1» sobre un objeto base (espada larga, cota de mallas): mágico. Si el compendio ya
  // tenía el objeto con su «+1» (la capa de resistencia +1), se deja como viene.
  const mejora = /\+(\d)/.exec(nombre);
  const defensa = (datos.system.armor?.value ?? 0) > 0;
  if (mejora && !hallado?.magico &&(datos.type === "weapon" || (datos.type === "equipment" && defensa))) {
    datos.system.masterwork = true;
    if (datos.type === "weapon") datos.system.enh = Number(mejora[1]);
    else datos.system.armor = { ...(datos.system.armor ?? {}), enh: Number(mejora[1]) };
  } else if (/gran calidad/i.test(nombre) && (datos.type === "weapon" || datos.type === "equipment")) {
    datos.system.masterwork = true;
  }
  return { datos, de: hallado?.de ?? null };
}
