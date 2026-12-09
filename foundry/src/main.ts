/* =============================================================================
   La Hermandad del Alba · módulo de Foundry (v13.351 y v12, pf1 11.11)

   El nexo entre Foundry y la app. Solo trabaja en el navegador del máster
   conectado (el «GM activo»), con la clave que da el despacho (Canales,
   Discord y Foundry → Clave del módulo), guardada en ese navegador.

   · Al abrir el mundo: primero aplica lo que espera en la cola de la app
     (oro, PG y objetos que cambiaron mientras Foundry estaba apagado) y luego
     sube todos los personajes de jugador, con los totales de Foundry.
   · Después: cada cambio en un personaje o en sus objetos se sube a los 3 s, y
     la cola se mira cada 30 s.
   · Cofres: los almacenes de Item Piles de las habitaciones (módulo «HDA ·
     Espacios») se suben con sus monedas y objetos, y quién tiene acceso; el
     jugador los ve en la app (solo lectura).
   · Tablón: los encargos del módulo «HDA - Tablón de misiones» se clavan en el
     tablón de la app (los disponibles y los en curso); se editan en Foundry.
   · Objetos creados en la app: se buscan en los compendios (objetos.ts: por el
     nombre español de Babele o por el inglés del Manual básico; las pociones,
     desde su conjuro) y se crean copiando el del compendio, con sus
     estadísticas y sus cambios. Si no se encuentran, como objeto genérico.
   · Codex HDA (codex.ts): los documentos del catálogo del Codex (cartas,
     libros…) se copian a la app con sus imágenes en WebP, al abrir el mundo y
     cada vez que cambian. Foundry manda: en la app solo se leen.
   · Objetos de la casa (propios.ts): la descripción y los bonos que les pone
     el máster en la app («+1 de mejora a Carisma») van a sus objetos como
     descripción y «cambios» de pf1. Se comparan en cada vuelta, sin cola.
   · PG ocultos (pg.ts): si el módulo «PF1 PG ocultos» tapa los PG de un
     personaje a su jugador, la ficha sube marcada y con la estimación de
     Health Estimate, y la app tampoco le da la cifra.
   · Conjuros del día (conjuros.ts): lo que el jugador prepara, lanza o
     descansa en la app llega por la cola y se aplica al actor (preparados,
     por lanzar y espacios gastados); los conjuros nuevos, desde el compendio.
   · Habitaciones (espacios.ts): las de «HDA · Espacios» se suben como se ven
     en su visor, con los muebles que se pueden poner en cada posición y lo
     que puede hacer cada personaje; lo que el jugador cambia en la app
     (muebles, nombre) llega por la cola y se guarda como en el visor.
   · Traer desde la app: sube la lista de personajes y PNJ (nombre, tipo,
     carpeta) y, cada 5 s, mira si el máster ha pedido alguno desde la ficha
     del despacho; contesta con el actor (fuente()) y la app lo convierte y lo
     guarda, como con el JSON de «Exportar datos».
   ============================================================================= */
import { convertirPf1 } from "../../src/lib/foundry/pf1";
import { fuente } from "./fuente";
import { cofres, esAlmacen, ESPACIOS, piles } from "./cofres";
import { AJUSTE_TABLON, misionesFoundry } from "./tablon";
import { datosDeObjeto } from "./objetos";
import { CODEX, diariosCodex, hayCodex, subirCodex } from "./codex";
import { ponerPropios } from "./propios";
import { conPgOcultos, esAjusteDePg } from "./pg";
import { aplicarConjuros } from "./conjuros";
import { aplicarEspacio, esDiarioDeEspacios, subirEspacios } from "./espacios";

const MOD = "hermandad-sync";
const SB_URL = import.meta.env.VITE_SUPABASE_URL;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

type Obj = Record<string, any>;
type Op = { id: number; actor: string; op: "oro" | "pg" | "crear_objeto" | "cambiar_objeto" | "borrar_objeto" | "conjuros" | "espacio"; datos: Obj };

const log = (...a: unknown[]) => console.log(`${MOD} |`, ...a);
const clave = (): string => (game.settings.get(MOD, "clave") ?? "").trim();
const soyQuienSincroniza = () => game.user?.isGM && (game.users.activeGM?.id ?? game.user.id) === game.user.id;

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

const personajes = () => game.actors.filter((a: any) => a.type === "character" && a.hasPlayerOwner);

async function subir(actor: any) {
  const c = convertirPf1(fuente(actor));
  const r = await rpc("foundry_subir", {
    p_clave: clave(), p_actor: actor.id, p_nombre: actor.name, p_ficha: conPgOcultos(c.ficha, actor), p_oro: c.oro, p_objetos: c.objetos,
  });
  if (r === "sin_vincular") log(`${actor.name}: subido; falta decir en la app de qué jugador es (despacho → Canales, Discord y Foundry).`);
  return r;
}

let misionesProgramadas: ReturnType<typeof setTimeout> | undefined;
async function subirMisiones() {
  const lista = misionesFoundry();
  if (lista === null) return;
  const n = await rpc("foundry_misiones", { p_clave: clave(), p_misiones: lista });
  log(`${n} encargos del tablón subidos.`);
}
function programarMisiones() {
  if (!soyQuienSincroniza() || !clave()) return;
  clearTimeout(misionesProgramadas);
  misionesProgramadas = setTimeout(() => subirMisiones().catch((e) => console.error(`${MOD} |`, e)), 2000);
}

let cofresProgramados: ReturnType<typeof setTimeout> | undefined;
async function subirCofres() {
  if (!piles()) return;
  const n = await rpc("foundry_cofres", { p_clave: clave(), p_cofres: cofres() });
  log(`${n} cofres subidos.`);
}
function programarCofres() {
  if (!soyQuienSincroniza() || !clave()) return;
  clearTimeout(cofresProgramados);
  cofresProgramados = setTimeout(() => subirCofres().catch((e) => console.error(`${MOD} |`, e)), 3000);
}

/* ------------------------------------------------------ aplicar la cola -- */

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

  if (op.op === "conjuros") {
    log(`Conjuros de ${actor.name}: ${await aplicarConjuros(actor, d)}`);
    return null;
  }

  if (op.op === "espacio") {
    log(`Habitación de ${actor.name}: ${await aplicarEspacio(actor, d)}`);
    return null;
  }

  if (op.op === "crear_objeto") {
    // Un documento del Codex dado en la app: el objeto como lo crea el Codex (con su journalId), así se lee
    // desde el inventario también en Foundry.
    const diario = d.codex ? game.journal.get(String(d.codex)) : null;
    if (diario) {
      const portada = diario.getFlag(CODEX, "libraryImages")?.cover;
      const [creado] = await actor.createEmbeddedDocuments("Item", [{
        name: String(d.item || diario.name),
        type: "loot",
        img: portada || `modules/${CODEX}/assets/codex-hda-default.svg`,
        system: {
          subType: "misc",
          quantity: Math.max(1, Number(d.cantidad) || 1),
          weight: { value: 0 },
          price: 0,
          carried: true,
          description: { value: `Objeto vinculado a «${diario.name}» en Codex HDA. Úsalo desde el inventario para leerlo. Usos ilimitados; no se consume al leer.` },
        },
        flags: { [CODEX]: { journalId: diario.id, journalUuid: diario.uuid, documentType: diario.getFlag(CODEX, "documentType") ?? "note", uniqueCopy: false, itemAccessOnly: true } },
      }]);
      log(`«${diario.name}» (Codex) → ${actor.name}`);
      return creado?.id ?? null;
    }
    const nombre = String(d.item);
    const { datos, de } = await datosDeObjeto(nombre, Math.max(1, Number(d.cantidad) || 1), d.ingles, d.notas);
    log(de ? `«${nombre}» → ${de}` : `«${nombre}»: no está en los compendios; objeto genérico.`);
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

/* Descripción y bonos de la app en los objetos (propios.ts). */
async function propios() {
  const n = await ponerPropios(await rpc("foundry_propios", { p_clave: clave() }));
  if (n) log(`${n} objetos al día con la descripción y los bonos de la app.`);
}

/* -------------------------------------------- traer actores desde la app -- */

/** Las carpetas de un actor, de fuera adentro: «PNJ / Taberna». */
function rutaCarpeta(f: any): string {
  const r: string[] = [];
  for (let c = f; c; c = c.folder) r.unshift(c.name);
  return r.join(" / ");
}
const listaActores = () => game.actors
  .filter((a: any) => a.type === "character" || a.type === "npc")
  .map((a: any) => ({ id: a.id, nombre: a.name, tipo: a.type, carpeta: rutaCarpeta(a.folder) || null, jugador: !!a.hasPlayerOwner }));

let listaSubida = "";
let listaProgramada: ReturnType<typeof setTimeout> | undefined;
/** La lista de actores, si ha cambiado desde la última vez (o siempre, con `forzar`). */
async function subirLista(forzar: boolean) {
  const lista = listaActores();
  const txt = JSON.stringify(lista);
  if (!forzar && txt === listaSubida) return;
  await rpc("foundry_lista_actores", { p_clave: clave(), p_actores: lista });
  listaSubida = txt;
  log(`Lista de ${lista.length} actores subida (para traerlos desde la app).`);
}
function programarLista() {
  if (!soyQuienSincroniza() || !clave()) return;
  clearTimeout(listaProgramada);
  listaProgramada = setTimeout(() => subirLista(false).catch((e) => console.warn(`${MOD} | lista de actores:`, e instanceof Error ? e.message : e)), 5000);
}

/** Lo que el máster ha pedido desde la app: el actor, tal como lo lee el conversor. */
let atendiendo = false;
async function atenderPedidos() {
  if (atendiendo || !soyQuienSincroniza() || !clave()) return;
  atendiendo = true;
  try {
    const pedidos: { id: number; actor: string }[] = (await rpc("foundry_por_traer", { p_clave: clave() })) ?? [];
    for (const p of pedidos) {
      const actor = game.actors.get(p.actor);
      let datos: Obj | null = null;
      let error: string | null = null;
      try {
        if (!actor) throw new Error("Ese actor ya no está en Foundry");
        datos = fuente(actor);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      await rpc("foundry_traido", { p_clave: clave(), p_id: p.id, p_actor: datos, p_error: error });
      log(`${actor?.name ?? p.actor} → app${error ? `: ${error}` : ""}`);
    }
  } catch (e) {
    console.warn(`${MOD} | traer actores:`, e instanceof Error ? e.message : e);
  } finally {
    atendiendo = false;
  }
}

/* --------------------------------------------------------------- ciclo -- */

let intervalo: ReturnType<typeof setInterval> | undefined;
let intervaloPedidos: ReturnType<typeof setInterval> | undefined;
let vueltas = 0;
let ocupado = false;

async function ciclo(todos: boolean) {
  if (ocupado || !soyQuienSincroniza() || !clave()) return;
  ocupado = true;
  try {
    await drenar();
    // Aparte: si falla (la app aún sin foundry_propios), lo demás sigue.
    await propios().catch((e) => console.warn(`${MOD} | bonos de objetos:`, e instanceof Error ? e.message : e));
    // Además de cada cambio, de vez en cuando todos (por si se ató un personaje nuevo en la app).
    if (todos || ++vueltas % 20 === 0) {
      for (const a of personajes()) await subir(a);
      await subirCofres();
      await subirMisiones();
      programarEspacios(false); // quién puede entrar cambia también con los propietarios de los personajes
      await subirLista(todos).catch((e) => console.warn(`${MOD} | lista de actores:`, e instanceof Error ? e.message : e));
    }
  } catch (e) {
    console.error(`${MOD} |`, e);
    if (todos) ui.notifications?.error(`Hermandad del Alba: ${e instanceof Error ? e.message : e}`);
  } finally {
    ocupado = false;
  }
}

async function arrancar() {
  if (intervalo) clearInterval(intervalo);
  if (intervaloPedidos) clearInterval(intervaloPedidos);
  if (!soyQuienSincroniza()) return;
  if (!clave()) {
    ui.notifications?.warn("Hermandad del Alba: falta la clave del módulo (Configurar ajustes → Ajustes de módulos).");
    return;
  }
  await ciclo(true);
  ui.notifications?.info(`Hermandad del Alba: sincronizando ${personajes().length} personajes con la app.`);
  intervalo = setInterval(() => ciclo(false), 30_000);
  intervaloPedidos = setInterval(atenderPedidos, 5000);
  programarCodex(null);
  programarEspacios(true);
}

/* Habitaciones de «HDA · Espacios»: al abrir el mundo, todas con sus imágenes;
   después, a los 4 s de cada cambio en sus diarios. Aparte del ciclo, como el
   Codex: la primera vez sube muchas imágenes. */
let espaciosImagenes = false;
let espaciosProgramado: ReturnType<typeof setTimeout> | undefined;
let espaciosOcupado = false;
function programarEspacios(imagenes: boolean) {
  if (!game.modules.get(ESPACIOS)?.active || !soyQuienSincroniza() || !clave()) return;
  espaciosImagenes ||= imagenes;
  clearTimeout(espaciosProgramado);
  espaciosProgramado = setTimeout(sincronizarEspacios, 4000);
}
async function sincronizarEspacios() {
  if (espaciosOcupado) return programarEspacios(false);
  espaciosOcupado = true;
  const imagenes = espaciosImagenes;
  espaciosImagenes = false;
  try {
    await subirEspacios(rpc, clave(), { url: SB_URL, key: SB_KEY }, imagenes, log);
  } catch (e) {
    console.error(`${MOD} | Habitaciones:`, e);
  } finally {
    espaciosOcupado = false;
  }
}

/* Codex HDA: al abrir el mundo, todos los documentos (y fuera de la app los que ya
   no están); después, cada diario del Codex que cambie, a los 5 s. Va aparte del
   ciclo: la primera vez sube muchas imágenes y no debe frenar la cola. */
const codexPendientes = new Set<string>();
let codexTodos = false;
let codexProgramado: ReturnType<typeof setTimeout> | undefined;
let codexOcupado = false;
function programarCodex(diario: any | null) {
  if (!hayCodex() || !soyQuienSincroniza() || !clave()) return;
  if (diario) codexPendientes.add(diario.id);
  else codexTodos = true;
  clearTimeout(codexProgramado);
  codexProgramado = setTimeout(sincronizarCodex, 5000);
}
async function sincronizarCodex() {
  if (codexOcupado) return programarCodex(null);
  codexOcupado = true;
  const todos = codexTodos;
  const ids = [...codexPendientes];
  codexTodos = false;
  codexPendientes.clear();
  try {
    const diarios = todos ? diariosCodex() : diariosCodex().filter((j: any) => ids.includes(j.id));
    // Uno que deja el catálogo (o se borra): basta con la limpieza de la subida completa.
    const salen = !todos && ids.some((id) => !diarios.some((j: any) => j.id === id));
    await subirCodex(rpc, clave(), { url: SB_URL, key: SB_KEY }, diarios, todos || salen, log);
  } catch (e) {
    console.error(`${MOD} | Codex:`, e);
  } finally {
    codexOcupado = false;
  }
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
// Un personaje cambia → se sube; un almacén (cofre) cambia → se suben los cofres.
const cambia = (actor: any) => (actor && esAlmacen(actor) ? programarCofres() : programar(actor));
Hooks.on("updateActor", (actor: any) => cambia(actor));
// La lista para traer actores desde la app: uno nuevo, borrado, renombrado o movido de carpeta (si no cambia, no se sube).
for (const h of ["createActor", "updateActor", "deleteActor"]) Hooks.on(h, () => programarLista());
for (const h of ["createFolder", "updateFolder", "deleteFolder"]) Hooks.on(h, (f: any) => { if (f?.type === "Actor") programarLista(); });
for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, (item: any) => cambia(item?.parent));
// El tablón de encargos: un ajuste del mundo (se crea la primera vez que se guarda).
// Los de «PF1 PG ocultos» o Health Estimate: cambia lo que ve el jugador de sus PG → todos los personajes.
for (const h of ["createSetting", "updateSetting"]) Hooks.on(h, (ajuste: any) => {
  if (ajuste?.key === AJUSTE_TABLON) programarMisiones();
  if (esAjusteDePg(ajuste?.key)) for (const a of personajes()) programar(a);
});
// Habitaciones de «HDA · Espacios»: cambia a quién pertenece un almacén (cofres) o lo que se ve en una
// (sus muebles, su nombre, sus permisos o el catálogo: con las imágenes, por si hay alguna nueva).
for (const h of ["createJournalEntry", "updateJournalEntry", "deleteJournalEntry"])
  Hooks.on(h, (doc: any) => {
    if (doc?.getFlag?.(ESPACIOS, "kind") === "space") programarCofres();
    if (esDiarioDeEspacios(doc)) programarEspacios(true);
  });
// Codex HDA: un diario o una de sus páginas cambia → ese documento a la app; carpetas → todos.
for (const h of ["createJournalEntry", "updateJournalEntry", "deleteJournalEntry"])
  Hooks.on(h, (doc: any) => { if (doc?.flags?.[CODEX]) programarCodex(doc); });
for (const h of ["createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage"])
  Hooks.on(h, (page: any) => { if (page?.parent?.flags?.[CODEX]) programarCodex(page.parent); });
for (const h of ["createFolder", "updateFolder", "deleteFolder"])
  Hooks.on(h, (f: any) => { if (f?.type === "JournalEntry") programarCodex(null); });
