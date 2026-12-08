/* =============================================================================
   Bonos de los objetos (los «propios» o de la casa: el anillo que da +1 al
   Carisma). Van en `inventario.bonos`, como [{ a, tipo, valor }].

   La app no los suma a la ficha: el módulo de Foundry los pone en el objeto
   como «cambios» de pf1 (con el objeto equipado, Foundry los suma) y la ficha
   vuelve con los totales. Sin Foundry, se enseñan en el equipo y el máster los
   suma a mano en la ficha.

   `pf1` es el objetivo y el tipo de bonificador de pf1 11 (buffTargets y
   bonusTypes de su config.mjs); las habilidades, `skill.<clave de pf1>`.
   ============================================================================= */
import { HABILIDADES } from "./ficha";

export type Bono = { a: string; tipo: string; valor: number };

export type Objetivo = { clave: string; nombre: string; grupo: string; frase: string; pf1?: string; unidad?: string };

const fijos: Objetivo[] = [
  { clave: "fue", nombre: "Fuerza", grupo: "Características", frase: "a Fuerza", pf1: "str" },
  { clave: "des", nombre: "Destreza", grupo: "Características", frase: "a Destreza", pf1: "dex" },
  { clave: "con", nombre: "Constitución", grupo: "Características", frase: "a Constitución", pf1: "con" },
  { clave: "int", nombre: "Inteligencia", grupo: "Características", frase: "a Inteligencia", pf1: "int" },
  { clave: "sab", nombre: "Sabiduría", grupo: "Características", frase: "a Sabiduría", pf1: "wis" },
  { clave: "car", nombre: "Carisma", grupo: "Características", frase: "a Carisma", pf1: "cha" },
  { clave: "ca", nombre: "CA", grupo: "Defensa", frase: "a la CA", pf1: "ac" },
  { clave: "ca-natural", nombre: "Armadura natural", grupo: "Defensa", frase: "a la armadura natural", pf1: "nac" },
  { clave: "dmc", nombre: "DMC", grupo: "Defensa", frase: "a la DMC", pf1: "cmd" },
  { clave: "salvaciones", nombre: "Todas las salvaciones", grupo: "Salvaciones", frase: "a las salvaciones", pf1: "allSavingThrows" },
  { clave: "fort", nombre: "Fortaleza", grupo: "Salvaciones", frase: "a Fortaleza", pf1: "fort" },
  { clave: "ref", nombre: "Reflejos", grupo: "Salvaciones", frase: "a Reflejos", pf1: "ref" },
  { clave: "vol", nombre: "Voluntad", grupo: "Salvaciones", frase: "a Voluntad", pf1: "will" },
  { clave: "ataque", nombre: "Ataque (todos)", grupo: "Ataque y daño", frase: "al ataque", pf1: "attack" },
  { clave: "ataque-cac", nombre: "Ataque cuerpo a cuerpo", grupo: "Ataque y daño", frase: "al ataque cuerpo a cuerpo", pf1: "mattack" },
  { clave: "ataque-dist", nombre: "Ataque a distancia", grupo: "Ataque y daño", frase: "al ataque a distancia", pf1: "rattack" },
  { clave: "dano", nombre: "Daño (todos)", grupo: "Ataque y daño", frase: "al daño", pf1: "damage" },
  { clave: "bmc", nombre: "BMC", grupo: "Ataque y daño", frase: "a la BMC", pf1: "cmb" },
  { clave: "ini", nombre: "Iniciativa", grupo: "Otros", frase: "a la iniciativa", pf1: "init" },
  { clave: "pg", nombre: "PG máximos", grupo: "Otros", frase: "a los PG máximos", pf1: "mhp" },
  { clave: "velocidad", nombre: "Velocidad (pies)", grupo: "Otros", frase: "a la velocidad", pf1: "landSpeed", unidad: " pies" },
  { clave: "nl", nombre: "Nivel de lanzador", grupo: "Otros", frase: "al nivel de lanzador", pf1: "cl" },
  { clave: "habilidades", nombre: "Todas las habilidades", grupo: "Habilidades", frase: "a todas las habilidades", pf1: "skills" },
];

/** A qué se puede sumar un bono: lo de arriba y cada habilidad del catálogo (`hab:sigilo`). */
export const OBJETIVOS: Objetivo[] = [
  ...fijos,
  ...HABILIDADES.map((h) => ({ clave: `hab:${h.clave}`, nombre: h.nombre, grupo: "Habilidades", frase: `a ${h.nombre}` })),
];

export const GRUPOS = [...new Set(OBJETIVOS.map((o) => o.grupo))];

export type TipoBono = { clave: string; nombre: string; frase: string; pf1: string };

/** Tipos de bonificador de PF1 (los del mismo tipo no se apilan, salvo esquiva, circunstancia, racial y sin tipo). */
export const TIPOS: TipoBono[] = [
  { clave: "mejora", nombre: "Mejora", frase: "de mejora", pf1: "enh" },
  { clave: "sin-tipo", nombre: "Sin tipo", frase: "", pf1: "untyped" },
  { clave: "desvio", nombre: "Desvío", frase: "de desvío", pf1: "deflection" },
  { clave: "esquiva", nombre: "Esquiva", frase: "de esquiva", pf1: "dodge" },
  { clave: "resistencia", nombre: "Resistencia", frase: "de resistencia", pf1: "resist" },
  { clave: "suerte", nombre: "Suerte", frase: "de suerte", pf1: "luck" },
  { clave: "moral", nombre: "Moral", frase: "de moral", pf1: "morale" },
  { clave: "perspicacia", nombre: "Perspicacia", frase: "de perspicacia", pf1: "insight" },
  { clave: "competencia", nombre: "Competencia", frase: "de competencia", pf1: "competence" },
  { clave: "circunstancia", nombre: "Circunstancia", frase: "de circunstancia", pf1: "circumstance" },
  { clave: "sagrado", nombre: "Sagrado", frase: "sagrado", pf1: "sacred" },
  { clave: "profano", nombre: "Profano", frase: "profano", pf1: "profane" },
  { clave: "inherente", nombre: "Inherente", frase: "inherente", pf1: "inherent" },
  { clave: "alquimico", nombre: "Alquímico", frase: "alquímico", pf1: "alchemical" },
  { clave: "racial", nombre: "Racial", frase: "racial", pf1: "racial" },
  { clave: "rasgo", nombre: "Rasgo", frase: "de rasgo", pf1: "trait" },
];

export const MAX_BONOS = 12;
export const MAX_VALOR = 100;

export const objetivoDe = (clave: string) => OBJETIVOS.find((o) => o.clave === clave);
export const tipoDe = (clave: string) => TIPOS.find((t) => t.clave === clave);

/** Lo que llegue (de la base de datos o de la cola) → solo los bonos que se entienden. */
export function limpiarBonos(v: unknown): Bono[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((b): Bono[] => {
    if (!b || typeof b !== "object") return [];
    const { a, tipo, valor } = b as Record<string, unknown>;
    if (typeof a !== "string" || !objetivoDe(a)) return [];
    if (typeof tipo !== "string" || !tipoDe(tipo)) return [];
    if (typeof valor !== "number" || !Number.isInteger(valor) || valor === 0 || Math.abs(valor) > MAX_VALOR) return [];
    return [{ a, tipo, valor }];
  }).slice(0, MAX_BONOS);
}

/** «+1 de mejora a Carisma», «−2 a Sigilo», «+10 pies de mejora a la velocidad». */
export function textoBono(b: Bono): string {
  const o = objetivoDe(b.a);
  const t = tipoDe(b.tipo);
  const cifra = `${b.valor < 0 ? "−" : "+"}${Math.abs(b.valor)}${o?.unidad ?? ""}`;
  return [cifra, t?.frase, o?.frase ?? `a ${b.a}`].filter(Boolean).join(" ");
}
