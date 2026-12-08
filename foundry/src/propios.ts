/* =============================================================================
   Lo propio de cada objeto que pone el máster en la app (la descripción y los
   bonos de un objeto de la casa: «+1 de mejora a Carisma»), en los objetos de
   Foundry. Los bonos van como «cambios» de pf1 (system.changes): con el objeto
   equipado, Foundry los suma, y la ficha vuelve a la app con los totales.

   No va por la cola: en cada vuelta se pide a la app lo que debe llevar cada
   objeto (foundry_propios) y se compara con lo que lleva (la firma, en las
   marcas del módulo). Así, lo que se cambió con el módulo viejo o apagado
   llega igual, y lo que la app quita se quita.

   Solo se tocan los cambios que puso la app (sus ids, en las marcas): los del
   compendio o los que se pongan a mano en Foundry se quedan. La descripción de
   la app sustituye a la del objeto, y si la app la quita vuelve la de antes.
   ============================================================================= */
import { limpiarBonos, objetivoDe, tipoDe, type Bono } from "../../src/lib/bonos";
import { HAB_PF1 } from "../../src/lib/foundry/pf1";
import { conFormatoAHtml } from "../../src/lib/foundry/html";

type Obj = Record<string, any>;
export const MOD = "hermandad-sync";
export type Propios = { descripcion: string | null; bonos: Bono[] };

/** Clave de habilidad de la ficha → la de pf1 («sigilo» → «ste»). */
const PF1_HAB: Record<string, string> = Object.fromEntries(Object.entries(HAB_PF1).map(([pf1, nuestra]) => [nuestra, pf1]));

/** Los bonos de la app como cambios de pf1 11 (sin _id). */
export function cambiosPf1(bonos: Bono[]): Obj[] {
  return bonos.flatMap((b) => {
    const t = tipoDe(b.tipo);
    const hab = b.a.startsWith("hab:") ? PF1_HAB[b.a.slice(4)] : null;
    const target = b.a.startsWith("hab:") ? (hab ? `skill.${hab}` : null) : objetivoDe(b.a)?.pf1;
    if (!target || !t) return [];
    return [{ formula: String(b.valor), operator: "add", target, type: t.pf1, priority: 0, value: b.valor }];
  });
}

/** Lo que manda la app para un objeto (o null: nada propio). */
export function propiosDe(o: Obj | null | undefined): Propios | null {
  if (!o) return null;
  const descripcion = typeof o.descripcion === "string" && o.descripcion.trim() ? o.descripcion : null;
  const bonos = limpiarBonos(o.bonos);
  return descripcion || bonos.length ? { descripcion, bonos } : null;
}

/** Firma de lo propio: si coincide con la de las marcas del objeto, ya está puesto. */
export const firma = (p: Propios | null) => (p ? JSON.stringify({ d: p.descripcion, b: p.bonos }) : null);

const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
/** Id de cambio de pf1 (8 letras y cifras), sin repetir los del objeto. */
function idCambio(usados: Set<string>): string {
  let id = "";
  do id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ABC[b % ABC.length]).join("");
  while (usados.has(id));
  usados.add(id);
  return id;
}

/** Qué cambiar en un objeto (`src`: sus datos, de toObject() o de dentro de un contenedor) para que lleve
    lo propio de la app. null: ya lo lleva. Las rutas son relativas al objeto (con `prefijo`, dentro de un contenedor). */
export function parche(src: Obj, p: Propios | null, prefijo = ""): Obj | null {
  const marcas: Obj = src?.flags?.[MOD] ?? {};
  if ((marcas.propios ?? null) === firma(p)) return null;

  const sys: Obj = src?.system ?? {};
  const nuestros = new Set<string>(Array.isArray(marcas.cambios) ? marcas.cambios : []);
  const otros = (Array.isArray(sys.changes) ? sys.changes : []).filter((c: Obj) => !nuestros.has(c?._id));
  const usados = new Set<string>(otros.map((c: Obj) => c?._id).filter(Boolean));
  const nuevos = cambiosPf1(p?.bonos ?? []).map((c) => ({ _id: idCambio(usados), ...c }));

  const r = (k: string) => `${prefijo}${k}`;
  const out: Obj = { [r("system.changes")]: [...otros, ...nuevos] };
  const f = `flags.${MOD}`;
  if (p?.descripcion) {
    // La primera vez se guarda la de Foundry, para devolverla si la app la quita.
    if (!("original" in marcas)) out[r(`${f}.original`)] = sys.description?.value ?? "";
    out[r("system.description.value")] = conFormatoAHtml(p.descripcion);
  } else if ("original" in marcas) {
    out[r("system.description.value")] = marcas.original ?? "";
    out[r(`${f}.-=original`)] = null;
  }
  if (p) {
    out[r(`${f}.cambios`)] = nuevos.map((c) => c._id);
    out[r(`${f}.propios`)] = firma(p);
  } else {
    out[r(`${f}.-=cambios`)] = null;
    out[r(`${f}.-=propios`)] = null;
  }
  return out;
}

/** Los objetos de los personajes vinculados, al día con la app. Devuelve cuántos ha tocado. */
export async function ponerPropios(datos: { actores?: unknown; objetos?: unknown } | null): Promise<number> {
  if (!datos) return 0;
  const deseado = new Map<string, Propios | null>();
  for (const o of Array.isArray(datos.objetos) ? datos.objetos : []) deseado.set(`${o?.actor}|${o?.id}`, propiosDe(o));
  let n = 0;
  for (const actorId of Array.isArray(datos.actores) ? datos.actores : []) {
    const actor = game.actors.get(String(actorId));
    if (!actor) continue;
    for (const item of actor.items) {
      const src = item.toObject();
      const cambios: Obj = { ...(parche(src, deseado.get(`${actor.id}|${item.id}`) ?? null) ?? {}) };
      // Lo que va dentro de un contenedor: «contenedor.objeto», como lo sube el conversor.
      if (item.type === "container") {
        for (const [sid, sub] of Object.entries<Obj>(src.system?.items ?? {})) {
          const q = parche(sub, deseado.get(`${actor.id}|${item.id}.${sub?._id || sid}`) ?? null, `system.items.${sid}.`);
          if (q) Object.assign(cambios, q);
        }
      }
      if (Object.keys(cambios).length) {
        await item.update(cambios);
        n++;
      }
    }
  }
  return n;
}
