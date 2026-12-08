/* Conjuros del día cambiados en la app (preparar, lanzar, descansar): la cola
   trae el estado entero (los libros y los conjuros con libro) y aquí se deja el
   actor igual. Después el actor se sube como siempre y la app queda al día.

   · Cada conjuro se busca en el actor por su id de Foundry (fid), por el
     compendio del que salió (uuid) o por el nombre, dentro de su libro. Si no
     está y viene del catálogo, se crea desde el compendio.
   · Preparado (max) y por lanzar (value = max − lanzados) en los libros que
     preparan; lo que ya no está preparado en la app se queda en el actor, a 0.
   · Espontáneos e híbridos: los espacios por lanzar de cada nivel (value). */

type Obj = Record<string, any>;

const origen = (i: Obj): string => i._stats?.compendiumSource ?? i.flags?.core?.sourceId ?? "";

export async function aplicarConjuros(actor: Obj, d: Obj): Promise<string> {
  const libros: Obj = d.libros && typeof d.libros === "object" ? d.libros : {};
  const lista: Obj[] = Array.isArray(d.conjuros) ? d.conjuros : [];
  const modo = (l: string) => libros[l]?.modo ?? "prepared";
  const hechizos: Obj[] = actor.items.filter((i: Obj) => i.type === "spell");
  const usados = new Set<string>();
  const cambios: Obj[] = [];
  const crear: Obj[] = [];

  for (const c of lista) {
    if (!c.libro || !(c.libro in libros)) continue;
    const max = Math.max(0, Number(c.preparado) || 0);
    const value = Math.max(0, max - (Number(c.lanzados) || 0));
    const libre = (i: Obj) => !usados.has(i.id) && i.system?.spellbook === c.libro;
    const porId = c.fid ? actor.items.get(c.fid) : null;
    const it = (porId?.type === "spell" ? porId : null)
      ?? hechizos.find((i) => libre(i) && !!c.uuid && origen(i) === c.uuid)
      ?? hechizos.find((i) => libre(i) && i.name === c.nombre);
    if (it) {
      usados.add(it.id);
      const p = it.system?.preparation ?? {};
      if (modo(c.libro) !== "spontaneous" && (p.max !== max || p.value !== value)) {
        cambios.push({ _id: it.id, "system.preparation.max": max, "system.preparation.value": value });
      }
    } else if (c.uuid && (max > 0 || modo(c.libro) === "spontaneous")) {
      const doc = await fromUuid(c.uuid).catch(() => null);
      if (!doc) continue;
      const datos = game.items.fromCompendium(doc);
      datos.system = { ...datos.system, spellbook: c.libro, preparation: { ...(datos.system?.preparation ?? {}), max, value } };
      crear.push(datos);
    }
  }

  // Lo que ya no está preparado en la app: a 0 (el conjuro se queda en el actor).
  for (const i of hechizos) {
    const l = i.system?.spellbook;
    if (usados.has(i.id) || !(l in libros) || modo(l) === "spontaneous") continue;
    const p = i.system?.preparation ?? {};
    if ((p.max ?? 0) > 0 || (p.value ?? 0) > 0) cambios.push({ _id: i.id, "system.preparation.max": 0, "system.preparation.value": 0 });
  }

  // Espontáneos e híbridos: los espacios que quedan de cada nivel.
  const espacios: Obj = {};
  for (const [k, l] of Object.entries(libros)) {
    if (modo(k) === "prepared") continue;
    const niveles = actor.system?.attributes?.spells?.spellbooks?.[k]?.spells ?? {};
    for (let n = 1; n <= 9; n++) {
      // Los niveles sin espacios traen max NaN (y el 0, Infinity): esos no se tocan.
      const max = niveles[`spell${n}`]?.max;
      if (typeof max !== "number" || !Number.isFinite(max)) continue;
      const value = Math.max(0, max - (Number((l as Obj)?.gastados?.[n]) || 0));
      if (niveles[`spell${n}`]?.value !== value) espacios[`system.attributes.spells.spellbooks.${k}.spells.spell${n}.value`] = value;
    }
  }

  if (cambios.length) await actor.updateEmbeddedDocuments("Item", cambios);
  if (crear.length) await actor.createEmbeddedDocuments("Item", crear);
  if (Object.keys(espacios).length) await actor.update(espacios);
  return `${cambios.length} cambiados, ${crear.length} nuevos, ${Object.keys(espacios).length} niveles`;
}
