/* =============================================================================
   PG ocultos: el módulo «PF1 PG ocultos» (pf1-hide-player-hp, en
   foundry/pf1-hide-player-hp) quita a los jugadores sus PG actuales en Foundry
   y les enseña la estimación de Health Estimate («Malherido»). Para que la app
   no los delate, a esos personajes la ficha sube con `pg.oculto = true` y la
   misma estimación (`pg.estimacion`), y get_ficha_revelada no le da al
   jugador `pg.actual` (supabase/migrations/20270113000000_pg_ocultos.sql). El
   máster los sigue viendo y cambiando en el despacho.

   Lo usan el módulo al subir cada personaje y scripts/foundry-resincronizar.mjs.
   ============================================================================= */

type Obj = Record<string, any>;
export type Estimacion = { texto: string; color?: string };

export const PG_OCULTOS = "pf1-hide-player-hp";
export const HEALTH_ESTIMATE = "healthEstimate";

// Los colores de Health Estimate («#d32f2f», «rgb(…)»); cualquier otra cosa no viaja.
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i;

function ajuste(clave: string): unknown {
  try { return game.settings.get(PG_OCULTOS, clave); } catch { return undefined; }
}

/** ¿Oculta «PF1 PG ocultos» los PG de este actor a su jugador? Como su shouldHide(), sin mirar quién mira. */
export function pgOcultos(actor: any): boolean {
  if (!actor || !game.modules.get(PG_OCULTOS)?.active || !ajuste("enabled")) return false;
  if (ajuste("scope") === "owned") return !!actor.hasPlayerOwner;
  return actor.type === "character" && !!actor.hasPlayerOwner;
}

/** Sin token en la escena: uno de mentira con el del prototipo (el de pf1 de Health Estimate solo lee token.actor). */
function tokenDe(actor: any): any {
  const activo = actor.getActiveTokens?.(true)?.[0];
  if (activo) return activo;
  const proto = actor.prototypeToken;
  const flags = proto?.flags ?? {};
  const documento = {
    actor,
    name: proto?.name ?? actor.name,
    disposition: proto?.disposition ?? CONST.TOKEN_DISPOSITIONS.FRIENDLY,
    flags,
    getFlag: (scope: string, clave: string) => foundry.utils.getProperty(flags, `${scope}.${clave}`),
  };
  return { actor, document: documento, name: documento.name, id: null, combatant: null };
}

/** La estimación de Health Estimate («Malherido» y su color), o null si no hay. */
export function estimacion(actor: any): Estimacion | null {
  const he = game.healthEstimate;
  if (!game.modules.get(HEALTH_ESTIMATE)?.active || typeof he?.getEstimation !== "function") return null;
  try {
    const { desc, color } = (he.getEstimation(tokenDe(actor)) ?? {}) as Obj;
    const texto = String(desc ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!texto) return null;
    return typeof color === "string" && COLOR.test(color.trim()) ? { texto, color: color.trim() } : { texto };
  } catch (e) {
    console.warn(`hermandad-sync | Health Estimate no ha podido estimar a ${actor?.name}:`, e);
    return null;
  }
}

/** La ficha convertida, con los PG marcados como ocultos (y la estimación) si en Foundry lo están. */
export function conPgOcultos<F extends Obj>(ficha: F, actor: any): F {
  if (!pgOcultos(actor)) return ficha;
  const est = estimacion(actor);
  return { ...ficha, pg: { ...(ficha.pg ?? {}), oculto: true, ...(est ? { estimacion: est } : {}) } };
}

/** ¿Es un ajuste que cambia lo que ve el jugador de sus PG (el de este módulo o el de Health Estimate)? */
export const esAjusteDePg = (clave: unknown) =>
  typeof clave === "string" && (clave.startsWith(`${PG_OCULTOS}.`) || clave.startsWith(`${HEALTH_ESTIMATE}.`));
