/* =============================================================================
   Habitaciones de «HDA · Espacios» → la app, y lo que decide allí el jugador,
   de vuelta.

   · Se leen con las funciones del propio módulo (store.mjs y model.mjs, que se
     importan de su carpeta): así la sala sale igual que en su visor, cada
     mueble con su posición, giro, escala, esquinas, capa, tinte y desenfoque.
   · De cada habitación sube: el fondo; cada posición con su mueble y todos los
     que se pueden poner ahí (los básicos y los desbloqueados), cada uno ya
     colocado, heredando la colocación del actual como hace el visor; las
     piezas expuestas con sus textos de inspección; y qué puede hacer cada
     personaje, por los usuarios que lo tienen como propietario (visitar,
     inspeccionar, decorar, administrar…), con las mismas reglas que Foundry.
   · Las imágenes van en WebP (1920 px como mucho) con las del Codex.
   · De la app llega por la cola «espacio»: `muebles` {posición: modelo o
     "empty"} y `nombre`. Se vuelve a comprobar el permiso del personaje y se
     guarda como lo haría el visor (selectFurniture).
   ============================================================================= */
import { ESPACIOS } from "./cofres";
import { normalizarRuta, subirRecurso } from "./codex";

type Obj = Record<string, any>;
type Libs = { store: Obj; model: Obj };

let libs: Promise<Libs | null> | undefined;

/** store.mjs y model.mjs de «HDA · Espacios» (los mismos que usa su visor). */
function librerias(): Promise<Libs | null> {
  if (!game.modules.get(ESPACIOS)?.active) return Promise.resolve(null);
  libs ??= (async () => {
    const ruta = (f: string) => foundry.utils.getRoute(`modules/${ESPACIOS}/scripts/${f}`);
    const [store, model] = await Promise.all([import(/* @vite-ignore */ ruta("store.mjs")), import(/* @vite-ignore */ ruta("model.mjs"))]);
    const falta = [
      ...["spaces", "data", "roomData", "selections", "furnitureTransforms", "furnitureCorners", "displayedExhibits", "inspection", "selectFurniture"].filter((k) => typeof store[k] !== "function"),
      ...["access", "variants", "chosen", "tileSprites", "inheritedTilePlacement", "validImageCorners"].filter((k) => typeof model[k] !== "function"),
    ];
    if (falta.length) throw new Error(`«HDA · Espacios» ${game.modules.get(ESPACIOS)?.version ?? ""} no trae ${falta.join(", ")}`);
    return { store, model };
  })().catch((e) => {
    console.warn("hermandad-sync | Habitaciones:", e instanceof Error ? e.message : e);
    libs = undefined;
    return null;
  });
  return libs;
}

const r2 = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const esquinas = (model: Obj, c: unknown) => (model.validImageCorners(c) ? (c as Obj[]).map((p) => ({ x: r4(p.x), y: r4(p.y) })) : undefined);

/** Un dibujo del visor (mueble o pieza) como lo pinta la app. */
function pieza(model: Obj, s: Obj): Obj {
  const p: Obj = {
    imagen: normalizarRuta(s.image), x: r2(s.x), y: r2(s.y), w: r2(s.w), escala: r2(s.scale ?? 1), giro: r2(s.rotation), capa: r2(s.layer),
  };
  if (s.flip === true) p.espejo = true;
  if (typeof s.opacity === "number" && s.opacity !== 1) p.opacidad = r2(s.opacity);
  if (typeof s.blur === "number" && s.blur > 0) p.desenfoque = r2(s.blur);
  if (typeof s.tint === "string" && /^#[0-9a-f]{6}$/i.test(s.tint)) p.tinte = s.tint;
  const e = esquinas(model, s.corners);
  if (e) p.esquinas = e;
  return p;
}

/** La sala (diario «room») de un espacio, como la busca el módulo. */
function salaDe(store: Obj, doc: any): any {
  const es = (j: any) => j?.getFlag(ESPACIOS, "kind") === "room" && j.getFlag(ESPACIOS, "space") === doc.id;
  const directa = game.journal.get(store.data(doc)?.room);
  if (es(directa)) return directa;
  const todas = game.journal.filter(es);
  return todas.length === 1 ? todas[0] : null;
}

/** Qué puede hacer en la habitación cada personaje: lo de los usuarios que lo tienen como propietario (y si es la suya). */
function accesoPorActor(store: Obj, model: Obj, doc: any): Record<string, Record<string, boolean>> {
  const config = store.data(doc) ?? {};
  const out: Record<string, Record<string, boolean>> = {};
  for (const u of game.users) {
    if (u.isGM || !doc.testUserPermission(u, "LIMITED")) continue;
    const p: Record<string, boolean> = model.access(config, u);
    if (!Object.values(p).some(Boolean)) continue;
    for (const a of game.actors.filter((x: any) => x.type === "character" && x.testUserPermission(u, "OWNER"))) {
      const antes = out[a.id] ?? {};
      out[a.id] = Object.fromEntries(Object.keys(p).map((k) => [k, Boolean(antes[k] || p[k])]));
    }
  }
  // La suya: el personaje asociado o uno del usuario propietario (en la app sale primero y en grande).
  const dueno = config.owner ? game.users.get(config.owner) : null;
  const suyos = dueno && !dueno.isGM ? game.actors.filter((x: any) => x.type === "character" && x.testUserPermission(dueno, "OWNER")).map((x: any) => x.id) : [];
  for (const id of [config.actor, ...suyos]) if (id && out[id]) out[id].propia = true;
  return out;
}

/** El ajuste con el que queda un modelo en su posición: el suyo o, si no tiene, el heredado del actual (como el visor). */
function ajusteDe(model: Obj, slot: Obj, actual: Obj | undefined, va: Obj, transforms: Obj, corners: Obj): Obj {
  const hereda = actual && va.id !== actual.id && !transforms[va.id] && !Object.hasOwn(corners, va.id);
  return hereda ? model.inheritedTilePlacement(slot, actual, va, transforms[actual.id], corners[actual.id]) : (transforms[va.id] ?? {});
}

/** Todas las habitaciones, listas para la app (foundry_espacios). null: sin «HDA · Espacios». */
export async function espaciosParaApp(): Promise<Obj[] | null> {
  const L = await librerias();
  if (!L) return null;
  const { store, model } = L;
  return store.spaces().map((doc: any) => {
    const v = store.roomData(doc);
    const config = store.data(doc) ?? {};
    const sel = store.selections(doc);
    const rutas = new Set<string>();
    const P = (s: Obj) => {
      const p = pieza(model, s);
      if (p.imagen) rutas.add(p.imagen);
      return p;
    };
    const posiciones = (v.template?.slots ?? []).map((slot: Obj) => {
      const transforms = store.furnitureTransforms(doc, slot.id);
      const corners = store.furnitureCorners(doc, slot.id);
      const actual = model.chosen(v, slot, sel);
      const opciones = model.variants(v, slot).map((va: Obj) => ({
        id: va.id, nombre: String(va.name ?? ""),
        piezas: model.tileSprites(slot, va, ajusteDe(model, slot, actual, va, transforms, corners), corners[va.id]).map(P),
      }));
      return { id: slot.id, nombre: String(slot.name ?? ""), actual: actual?.id ?? "empty", opciones };
    });
    const expuestas = store.displayedExhibits(doc, v).map((e: Obj) => ({ id: e.id, nombre: String(e.name ?? ""), ...P(e) }));
    const textos = Object.fromEntries(expuestas
      .map((e: Obj) => [e.id, store.inspection(doc, e.id)])
      .filter(([, t]: [string, unknown]) => typeof t === "string" && t.trim()));
    const bg = v.template?.backgroundPlacement ?? {};
    const fondo: Obj = { imagen: normalizarRuta(v.template?.image), x: r2(bg.x ?? 0), y: r2(bg.y ?? 0) };
    const e = esquinas(model, bg.corners);
    if (e) fondo.esquinas = e;
    if (fondo.imagen) rutas.add(fondo.imagen);
    const almacen = typeof config.storageActor === "string" ? config.storageActor.split(".").pop() || null : null;
    return {
      id: doc.id, nombre: String(v.name ?? doc.name), categoria: String(v.category ?? ""), titular: v.assignment?.label || null, almacen,
      datos: { fondo, posiciones, expuestas }, textos, acceso: accesoPorActor(store, model, doc), rutas: [...rutas],
    };
  });
}

type Rpc = (fn: string, args: Obj) => Promise<any>;

/** Sube las habitaciones y, con `imagenes`, las imágenes que aún no estén (o hayan cambiado). */
export async function subirEspacios(rpc: Rpc, clave: string, sb: { url: string; key: string }, imagenes: boolean, log: (...a: unknown[]) => void) {
  const espacios = await espaciosParaApp();
  if (!espacios) return;
  const n = await rpc("foundry_espacios", { p_clave: clave, p_espacios: espacios });
  log(`${n} habitaciones subidas.`);
  if (!imagenes) return;
  const conocidos: Record<string, string> = (await rpc("foundry_codex_recursos", { p_clave: clave })) ?? {};
  let nuevas = 0;
  for (const ruta of new Set(espacios.flatMap((e) => e.rutas as string[]))) {
    if (/^https?:\/\//i.test(ruta)) continue;
    const antes = conocidos[ruta];
    try {
      await subirRecurso(ruta, conocidos, clave, sb, 1920);
      if (conocidos[ruta] !== antes) nuevas++;
    } catch (e) {
      console.warn("hermandad-sync | Habitaciones:", e instanceof Error ? e.message : e);
    }
  }
  if (nuevas) log(`Habitaciones: ${nuevas} imágenes nuevas.`);
}

/** Lo que pide la app para una habitación (op «espacio»), con el permiso del personaje. */
export async function aplicarEspacio(actor: any, d: Obj): Promise<string> {
  const L = await librerias();
  if (!L) throw new Error("«HDA · Espacios» no está activo");
  const { store, model } = L;
  const doc = store.spaces().find((j: any) => j.id === String(d.espacio ?? ""));
  if (!doc) throw new Error("Esa habitación ya no está en Foundry");
  const p = accesoPorActor(store, model, doc)[actor.id] ?? {};
  const hecho: string[] = [];

  if (d.muebles && typeof d.muebles === "object") {
    if (!p.visit || !p.decorate) throw new Error(`${actor.name} no puede decorar esta habitación`);
    for (const [slotId, modelo] of Object.entries(d.muebles as Obj)) {
      const v = store.roomData(doc);
      const slot = (v.template?.slots ?? []).find((s: Obj) => s.id === slotId);
      if (!slot) continue;
      const nuevo = modelo === "empty" ? null : model.variants(v, slot).find((x: Obj) => x.id === modelo);
      if (modelo !== "empty" && !nuevo) continue; // ya no se puede poner: se queda como está
      const transforms = store.furnitureTransforms(doc, slot.id);
      const corners = store.furnitureCorners(doc, slot.id);
      const actual = model.chosen(v, slot, store.selections(doc));
      // Como «Guardar tile» del visor: si el nuevo no tiene colocación propia, hereda la del actual.
      const hereda = nuevo && actual && nuevo.id !== actual.id && !transforms[nuevo.id] && !Object.hasOwn(corners, nuevo.id);
      await store.selectFurniture(doc, slot.id, nuevo ? nuevo.id : "empty", {},
        hereda ? { [nuevo.id]: ajusteDe(model, slot, actual, nuevo, transforms, corners) } : {});
      hecho.push(`${slot.name}: ${nuevo?.name ?? "vacío"}`);
    }
  }

  const nombre = typeof d.nombre === "string" ? d.nombre.trim().slice(0, 80) : "";
  if (nombre) {
    if (!p.admin) throw new Error(`${actor.name} no puede administrar esta habitación`);
    // Como un jugador que administra: solo el estado de la sala (nombre, categoría y piezas).
    const sala = salaDe(store, doc);
    if (!sala) throw new Error("La habitación no tiene sala");
    await sala.update({ [`flags.${ESPACIOS}.data`]: JSON.stringify({ ...(store.data(sala) ?? {}), name: nombre }) });
    hecho.push(`nombre «${nombre}»`);
  }
  return `«${store.roomData(doc).name}»: ${hecho.join(" · ") || "nada que cambiar"}`;
}

/** Los diarios de «HDA · Espacios» que cambian lo que se ve de una habitación. */
export const esDiarioDeEspacios = (doc: any) => ["space", "room", "decor", "details", "catalog"].includes(doc?.getFlag?.(ESPACIOS, "kind"));
