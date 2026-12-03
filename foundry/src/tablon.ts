/* El tablón de encargos de Foundry (módulo «HDA - Tablón de misiones»): un
   ajuste del mundo con la lista de misiones. Se sube tal cual; la app decide
   qué se clava (supabase/migrations/20261215000000_tablon_foundry.sql). */

export const TABLON = "hda-tablon-misiones";
export const AJUSTE_TABLON = `${TABLON}.missions`;

/** Las misiones del tablón de Foundry, o null si el módulo no está activo. */
export function misionesFoundry(): Record<string, unknown>[] | null {
  if (!game.modules.get(TABLON)?.active || !game.settings.settings.has(AJUSTE_TABLON)) return null;
  const lista = game.settings.get(TABLON, "missions");
  return Array.isArray(lista) ? lista : [];
}
