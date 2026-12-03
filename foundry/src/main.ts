/* =============================================================================
   La Hermandad del Alba · módulo de Foundry (v12, pf1 11.11)

   El nexo entre Foundry y la app. Solo trabaja en el navegador del máster
   conectado (el «GM activo»), con la clave que da el despacho (Canales,
   Discord y Foundry → Clave del módulo), guardada en ese navegador.

   · Al abrir el mundo: primero aplica lo que espera en la cola de la app
     (oro, PG y objetos que cambiaron mientras Foundry estaba apagado) y luego
     sube todos los personajes de jugador, con los totales de Foundry.
   · Después: cada cambio en un personaje o en sus objetos se sube a los 3 s, y
     la cola se mira cada 30 s.
   · Objetos creados en la app: se buscan en los compendios (por el nombre
     español de Babele o por el inglés del Manual básico) y se crean copiando
     el del compendio, con sus estadísticas. Si no se encuentran, como objeto
     genérico con su nombre.
   ============================================================================= */
import { convertirPf1, type FuentePf1 } from "../../src/lib/foundry/pf1";

const MOD = "hermandad-sync";
const SB_URL = import.meta.env.VITE_SUPABASE_URL;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
// Primero los compendios de pf1 con objetos; luego cualquier otro de objetos (módulos).
const PACKS = ["pf1.weapons-and-ammo", "pf1.armors-and-shields", "pf1.items"];

type Obj = Record<string, any>;
type Op = { id: number; actor: string; op: "oro" | "pg" | "crear_objeto" | "cambiar_objeto" | "borrar_objeto"; datos: Obj };

const log = (...a: unknown[]) => console.log(`${MOD} |`, ...a);
const clave = (): string => (game.settings.get(MOD, "clave") ?? "").trim();
const soyQuienSincroniza = () => game.user?.isGM && (game.users.activeGM?.id ?? game.user.id) === game.user.id;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

async function rpc(fn: string, args: Obj): Promise<any> {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const t = await r.text();
  if (!r.ok) {
    let msg = t;
    try { msg = JSON.parse(t).message ?? t; } catch { /* texto tal cual */ }
    throw new Error(msg);
  }
  return t ? JSON.parse(t) : null;
}

/* ----------------------------------------------------------- subir actor -- */

/** «@UUID[…]» sin etiqueta → con el nombre real (del índice del compendio, ya traducido por Babele). */
function conNombres(html: unknown): unknown {
  if (typeof html !== "string") return html;
  return html.replace(/@UUID\[([^\]]+)\](?!\{)/g, (m, uuid: string) => {
    try {
      const doc = fromUuidSync(uuid);
      return doc?.name ? `@UUID[${uuid}]{${doc.name}}` : m;
    } catch {
      return m;
    }
  });
}

/** Lo que el conversor necesita del actor, con los totales que ya ha calculado Foundry. */
function fuente(actor: any): FuentePf1 {
  const s = actor.system;
  const at = s.attributes ?? {};
  const system = foundry.utils.deepClone({
    abilities: s.abilities,
    attributes: {
      hp: { max: at.hp?.max, value: at.hp?.value, offset: at.hp?.offset },
      ac: at.ac, bab: at.bab, cmb: at.cmb, cmd: at.cmd, savingThrows: at.savingThrows,
      init: at.init, speed: at.speed, acp: at.acp,
    },
    details: s.details,
    skills: s.skills,
    currency: s.currency,
    altCurrency: s.altCurrency,
    traits: s.traits,
  });
  if (system.details?.biography) system.details.biography.value = conNombres(system.details.biography.value);
  const items = actor.items.map((i: any) => {
    const o = i.toObject();
    o._id = i.id;
    if (o.system?.description) o.system.description.value = conNombres(o.system.description.value);
    return o;
  });
  return { name: actor.name, type: actor.type, _id: actor.id, system, items };
}

const personajes = () => game.actors.filter((a: any) => a.type === "character" && a.hasPlayerOwner);

async function subir(actor: any) {
  const c = convertirPf1(fuente(actor));
  const r = await rpc("foundry_subir", {
    p_clave: clave(), p_actor: actor.id, p_nombre: actor.name, p_ficha: c.ficha, p_oro: c.oro, p_objetos: c.objetos,
  });
  if (r === "sin_vincular") log(`${actor.name}: subido; falta decir en la app de qué jugador es (despacho → Canales, Discord y Foundry).`);
  return r;
}

/* ------------------------------------------------------ aplicar la cola -- */

/** Busca un objeto en los compendios: por el nombre (español, de Babele) o por el inglés. */
async function buscarEnCompendios(nombre: string, ingles?: string | null): Promise<Obj | null> {
  const base = nombre.replace(/\s*\+\d.*$/, "").replace(/\s+de gran calidad$/i, "").replace(/\s*\([^)]*\)\s*$/, "");
  const buscados = new Set([norm(nombre), norm(base)]);
  const en = ingles ? norm(ingles) : null;
  const packs = [
    ...PACKS.map((id) => game.packs.get(id)).filter(Boolean),
    ...game.packs.filter((p: any) => p.documentName === "Item" && !PACKS.includes(p.collection)),
  ];
  for (const pack of packs) {
    const index = await pack.getIndex({ fields: ["flags.babele.originalName"] });
    const hit = index.find((e: any) => buscados.has(norm(e.name)))
      ?? (en ? index.find((e: any) => norm(e.flags?.babele?.originalName ?? e.originalName ?? "") === en || norm(e.name) === en) : undefined);
    if (hit) {
      const doc = await pack.getDocument(hit._id);
      log(`«${nombre}» → ${pack.collection} «${doc.name}»`);
      return game.items.fromCompendium(doc);
    }
  }
  return null;
}

/** El total de monedas de pf1 (pp, gp, sp, cp) en piezas de cobre. */
const enCobre = (c: Obj | undefined) => ((c?.pp ?? 0) * 1000) + ((c?.gp ?? 0) * 100) + ((c?.sp ?? 0) * 10) + (c?.cp ?? 0);

async function aplicar(op: Op): Promise<string | null> {
  const actor = game.actors.get(op.actor);
  if (!actor) throw new Error("Ese personaje ya no está en Foundry");
  const d = op.datos;

  if (op.op === "oro") {
    // La app guarda el total en po (monedas normales + las sin peso); las sin peso no se tocan.
    let resto = Math.max(0, Math.round(Number(d.total) * 100) - enCobre(actor.system.altCurrency));
    const pp = Math.min(actor.system.currency?.pp ?? 0, Math.floor(resto / 1000));
    resto -= pp * 1000;
    const gp = Math.floor(resto / 100);
    resto -= gp * 100;
    const sp = Math.floor(resto / 10);
    const cp = resto - sp * 10;
    await actor.update({ "system.currency.pp": pp, "system.currency.gp": gp, "system.currency.sp": sp, "system.currency.cp": cp });
    return null;
  }

  if (op.op === "pg") {
    // pf1 guarda los PG actuales como diferencia con el máximo.
    const max = actor.system.attributes?.hp?.max ?? 0;
    await actor.update({ "system.attributes.hp.offset": Number(d.actual) - max });
    return null;
  }

  if (op.op === "crear_objeto") {
    const nombre = String(d.item);
    const datos: Obj = (await buscarEnCompendios(nombre, d.ingles)) ?? { name: nombre, type: "loot", system: { subType: "misc" } };
    datos.name = nombre;
    datos.system = { ...(datos.system ?? {}), quantity: Math.max(1, Number(d.cantidad) || 1) };
    const mejora = /\+(\d)/.exec(nombre);
    if (mejora && (datos.type === "weapon" || datos.type === "equipment")) {
      datos.system.masterwork = true;
      if (datos.type === "weapon") datos.system.enh = Number(mejora[1]);
      else datos.system.armor = { ...(datos.system.armor ?? {}), enh: Number(mejora[1]) };
    } else if (/gran calidad/i.test(nombre)) {
      datos.system.masterwork = true;
    }
    const [creado] = await actor.createEmbeddedDocuments("Item", [datos]);
    return creado?.id ?? null;
  }

  // Objetos dentro de un contenedor: «contenedor.objeto».
  const [id, dentro] = String(d.foundry_item_id).split(".");
  const item = actor.items.get(id);

  if (op.op === "cambiar_objeto") {
    if (!item) throw new Error("Ese objeto ya no está en Foundry");
    const cantidad = Math.max(1, Number(d.cantidad) || 1);
    if (dentro) await item.update({ [`system.items.${dentro}.name`]: d.item, [`system.items.${dentro}.system.quantity`]: cantidad });
    else await item.update({ name: d.item, "system.quantity": cantidad });
    return null;
  }

  if (op.op === "borrar_objeto") {
    if (!item) return null; // ya no estaba: hecho
    if (dentro) await item.update({ [`system.items.-=${dentro}`]: null });
    else await item.delete();
    return null;
  }
  throw new Error(`Operación desconocida: ${op.op}`);
}

async function drenar() {
  const ops: Op[] = (await rpc("foundry_pendientes", { p_clave: clave() })) ?? [];
  for (const op of ops) {
    let error: string | null = null;
    let itemId: string | null = null;
    try {
      itemId = await aplicar(op);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      console.warn(`${MOD} | ${op.op}:`, error);
    }
    await rpc("foundry_hecho", { p_clave: clave(), p_id: op.id, p_error: error, p_item_id: itemId });
  }
  if (ops.length) {
    log(`${ops.length} cambios de la app aplicados.`);
    for (const id of new Set(ops.map((o) => o.actor))) {
      const a = game.actors.get(id);
      if (a) await subir(a);
    }
  }
}

/* --------------------------------------------------------------- ciclo -- */

let intervalo: ReturnType<typeof setInterval> | undefined;
let vueltas = 0;
let ocupado = false;

async function ciclo(todos: boolean) {
  if (ocupado || !soyQuienSincroniza() || !clave()) return;
  ocupado = true;
  try {
    await drenar();
    // Además de cada cambio, de vez en cuando todos (por si se ató un personaje nuevo en la app).
    if (todos || ++vueltas % 20 === 0) for (const a of personajes()) await subir(a);
  } catch (e) {
    console.error(`${MOD} |`, e);
    if (todos) ui.notifications?.error(`Hermandad del Alba: ${e instanceof Error ? e.message : e}`);
  } finally {
    ocupado = false;
  }
}

async function arrancar() {
  if (intervalo) clearInterval(intervalo);
  if (!soyQuienSincroniza()) return;
  if (!clave()) {
    ui.notifications?.warn("Hermandad del Alba: falta la clave del módulo (Configurar ajustes → Ajustes de módulos).");
    return;
  }
  await ciclo(true);
  ui.notifications?.info(`Hermandad del Alba: sincronizando ${personajes().length} personajes con la app.`);
  intervalo = setInterval(() => ciclo(false), 30_000);
}

/* Cada cambio en un personaje (o en sus objetos), a la app a los 3 s. */
const programados = new Map<string, ReturnType<typeof setTimeout>>();
function programar(actor: any) {
  if (!actor || actor.type !== "character" || !actor.hasPlayerOwner || !soyQuienSincroniza() || !clave()) return;
  clearTimeout(programados.get(actor.id));
  programados.set(actor.id, setTimeout(() => {
    programados.delete(actor.id);
    if (!ocupado) subir(actor).catch((e) => console.error(`${MOD} |`, e));
    else programar(actor);
  }, 3000));
}

Hooks.once("init", () => {
  game.settings.register(MOD, "clave", {
    name: "Clave de la Hermandad",
    hint: "La genera la app en Despacho → Canales, Discord y Foundry. Se guarda solo en este navegador (el del máster).",
    scope: "client",
    config: true,
    type: String,
    default: "",
    onChange: () => arrancar(),
  });
});
Hooks.once("ready", () => { arrancar(); });
Hooks.on("updateActor", (actor: any) => programar(actor));
for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, (item: any) => programar(item?.parent));
