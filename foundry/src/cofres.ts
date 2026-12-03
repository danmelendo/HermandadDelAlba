/* Los cofres de la sede: almacenes de Item Piles de las habitaciones de
   «HDA · Espacios». Cada uno, con su dinero, sus objetos y quién tiene acceso. */
import { convertirPf1 } from "../../src/lib/foundry/pf1";
import { fuente } from "./fuente";

type Obj = Record<string, any>;

export const ESPACIOS = "espacios-hda";
export const piles = () => (game.modules.get("item-piles")?.active ? game.itempiles?.API : undefined);
export const esAlmacen = (a: any) => { const api = piles(); return !!api && !!(api.isItemPileVault?.(a)); };

/** Las habitaciones de «HDA · Espacios»: qué almacén tienen, de qué personaje son y quién es su dueño. */
function habitaciones(): { nombre: string; almacen: string; actor: string | null; dueno: string | null }[] {
  if (!game.modules.get(ESPACIOS)?.active) return [];
  return game.journal
    .filter((j: any) => j.getFlag(ESPACIOS, "kind") === "space")
    .flatMap((j: any) => {
      let d: Obj = {};
      try { d = JSON.parse(j.getFlag(ESPACIOS, "data") ?? "{}"); } catch { /* sin datos */ }
      const almacen = typeof d.storageActor === "string" ? d.storageActor.split(".").pop() : "";
      return almacen ? [{ nombre: j.name, almacen, actor: d.actor || null, dueno: d.owner || null }] : [];
    });
}

/** Cada almacén (vault) con su dinero, sus objetos y los actores que tienen acceso. */
export function cofres(): Obj[] {
  if (!piles()) return [];
  const habs = habitaciones();
  const personajeDe = (usuario: string | null | undefined) => (usuario ? game.users.get(usuario)?.character?.id ?? null : null);
  return game.actors.filter(esAlmacen).map((a: any) => {
    const hab = habs.find((h) => h.almacen === a.id);
    const acceso = (a.getFlag("item-piles", "data")?.vaultAccess ?? []) as { uuid?: string }[];
    const actores = new Set<string>();
    if (hab?.actor) actores.add(hab.actor);
    const deDueno = personajeDe(hab?.dueno);
    if (deDueno) actores.add(deDueno);
    for (const x of acceso) {
      const [tipo, id] = (x.uuid ?? "").split(".");
      const pj = tipo === "Actor" ? id : tipo === "User" ? personajeDe(id) : null;
      if (pj) actores.add(pj);
    }
    const c = convertirPf1(fuente(a));
    return { id: a.id, nombre: a.name, espacio: hab?.nombre ?? null, oro: c.oro ?? 0, objetos: c.objetos, actores: [...actores] };
  });
}

