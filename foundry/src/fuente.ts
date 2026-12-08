/* Lo que el conversor (src/lib/foundry/pf1.ts) necesita de un actor de Foundry. */
import type { FuentePf1 } from "../../src/lib/foundry/pf1";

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
export function fuente(actor: any): FuentePf1 {
  const s = actor.system;
  const at = s.attributes ?? {};
  const system = foundry.utils.deepClone({
    abilities: s.abilities,
    attributes: {
      hp: { max: at.hp?.max, value: at.hp?.value, offset: at.hp?.offset },
      ac: at.ac, bab: at.bab, cmb: at.cmb, cmd: at.cmd, savingThrows: at.savingThrows,
      init: at.init, speed: at.speed, acp: at.acp,
      // Los libros de conjuros, con los espacios por día que calcula Foundry (max).
      spells: at.spells,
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

