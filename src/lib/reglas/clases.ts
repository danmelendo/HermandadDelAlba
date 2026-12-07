import type { Atributo } from "../ficha";
import type { Rasgo } from "./razas";

/* Las 11 clases del Manual básico de Pathfinder 1e, el pistolero (Combate
   definitivo) y las 6 de la Guía del jugador avanzada, del nivel 1 al 20. Habilidades de clase con las claves de
   HABILIDADES. Las usan el asistente del despacho (escribe en la ficha los
   rasgos hasta el nivel del PJ) y el apartado «Clases y razas» de Reglas.
   «(ya sumado)» en un texto es una nota para quien lee la ficha: el asistente
   ya lo ha puesto en su sitio. Reglas lo quita. */

export type Salvacion = "fort" | "ref" | "vol";
/** ar: hechicero y mago; br: bardo; cl: clérigo (y oráculo); dr: druida; pa: paladín; ex: explorador;
    al: alquimista; bj: bruja; in: inquisidor; su: invocador (de estas cuatro no hay conjuros en conjuros.ts). */
export type ListaConjuros = "ar" | "br" | "cl" | "dr" | "pa" | "ex" | "al" | "bj" | "in" | "su";

export type Magia = {
  lista: ListaConjuros;
  atributo: Atributo;
  /** Conjuros por día por nivel de clase (índice 0 = nivel 1); dentro, por nivel de conjuro desde 0.
      null = todavía no lanza de ese nivel. 0 = solo los adicionales por atributo alto. */
  porDia: (number | null)[][];
  /** Conjuros conocidos (bardo y hechicero), misma forma. */
  conocidos?: (number | null)[][];
  /** Conjuros de dominio (clérigo) o de escuela (mago): +1 por nivel de conjuro. */
  extra?: string;
  /** Si no son conjuros: «Extractos» (alquimista). */
  titulo?: string;
};

export type Clase = {
  clave: string;
  nombre: string;
  ingles: string;
  /** Qué es, en una frase. */
  rol: string;
  alineamiento: string;
  competencias: string;
  dg: number;
  rangos: number;
  ataque: "alto" | "medio" | "bajo";
  buenas: Salvacion[];
  habilidades: string[];
  rasgos: Rasgo[];
  magia?: Magia;
  /** Una tabla propia, aparte de la de progresión (la ráfaga del monje, el eidolon…): un valor por nivel en cada columna. */
  tabla?: { titulo: string; nota?: string; columnas: { titulo: string; valores: string[] }[] };
  /** Nivel en el que gana +10 pies de movimiento rápido. */
  rapido?: number;
  /** Libro, si no es del Manual básico. */
  libro?: string;
};

const CONOCIMIENTOS = ["arcano", "dungeons", "geografia", "historia", "ingenieria", "local", "naturaleza", "nobleza", "planos", "religion"].map((c) => `conocimiento-${c}`);
const con = (...c: string[]) => c.map((x) => `conocimiento-${x}`);

const R = (nivel: number, nombre: string, texto: string, ingles?: string): Rasgo => (ingles ? { nivel, nombre, texto, ingles } : { nivel, nombre, texto });
/** Un rasgo que se repite o sube en varios niveles: «Ataque furtivo +2d6» en el 3, «+3d6» en el 5… */
const serie = (niveles: number[], hacer: (nivel: number, i: number) => Rasgo) => niveles.map(hacer);
const desde = (primero: number, paso: number, ultimo = 20) => Array.from({ length: Math.floor((ultimo - primero) / paso) + 1 }, (_, i) => primero + i * paso);
const ORDINAL = ["", "1.º", "2.º", "3.º", "4.º", "5.º", "6.º"];

export const signo = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

/** Los ataques de un ataque completo con ese ataque base: +6/+1, +11/+6/+1… (hasta 4). */
export function ataquesDe(bab: number): number[] {
  const r = [bab];
  for (let x = bab - 5; x > 0 && r.length < 4; x -= 5) r.push(x);
  return r;
}
export const ataques = (bab: number) => ataquesDe(bab).map(signo).join("/");

/** Ráfaga de golpes del monje: su nivel como ataque base, −2, y uno más con el
    primer bonificador (con el segundo desde el 8 y con el tercero desde el 15). */
function rafaga(nivel: number): string {
  const dobles = nivel >= 15 ? 3 : nivel >= 8 ? 2 : 1;
  return ataquesDe(nivel).flatMap((x, i) => (i < dobles ? [x - 2, x - 2] : [x - 2])).map(signo).join("/");
}

/** Lanzadores completos (clérigo, druida, mago): por día, del 0 al 9. */
const COMPLETO: number[][] = [
  [3, 1], [4, 2], [4, 2, 1], [4, 3, 2], [4, 3, 2, 1],
  [4, 3, 3, 2], [4, 4, 3, 2, 1], [4, 4, 3, 3, 2], [4, 4, 4, 3, 2, 1], [4, 4, 4, 3, 3, 2],
  [4, 4, 4, 4, 3, 2, 1], [4, 4, 4, 4, 3, 3, 2], [4, 4, 4, 4, 4, 3, 2, 1], [4, 4, 4, 4, 4, 3, 3, 2], [4, 4, 4, 4, 4, 4, 3, 2, 1],
  [4, 4, 4, 4, 4, 4, 3, 3, 2], [4, 4, 4, 4, 4, 4, 4, 3, 2, 1], [4, 4, 4, 4, 4, 4, 4, 3, 3, 2], [4, 4, 4, 4, 4, 4, 4, 4, 3, 3], [4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
];
/** Lanzadores de 6 niveles (bardo, inquisidor, invocador; extractos del alquimista): por día, del 1 al 6. */
const SEIS: (number | null)[][] = [
  [null, 1], [null, 2], [null, 3], [null, 3, 1], [null, 4, 2], [null, 4, 3], [null, 4, 3, 1], [null, 4, 4, 2], [null, 5, 4, 3], [null, 5, 4, 3, 1],
  [null, 5, 4, 4, 2], [null, 5, 5, 4, 3], [null, 5, 5, 4, 3, 1], [null, 5, 5, 4, 4, 2], [null, 5, 5, 5, 4, 3],
  [null, 5, 5, 5, 4, 3, 1], [null, 5, 5, 5, 4, 4, 2], [null, 5, 5, 5, 5, 4, 3], [null, 5, 5, 5, 5, 5, 4], [null, 5, 5, 5, 5, 5, 5],
];
const SEIS_CONOCIDOS: (number | null)[][] = [
  [4, 2], [5, 3], [6, 4], [6, 4, 2], [6, 4, 3], [6, 4, 4], [6, 5, 4, 2], [6, 5, 4, 3], [6, 5, 4, 4], [6, 5, 5, 4, 2],
  [6, 6, 5, 4, 3], [6, 6, 5, 4, 4], [6, 6, 5, 5, 4, 2], [6, 6, 6, 5, 4, 3], [6, 6, 6, 5, 4, 4],
  [6, 6, 6, 5, 5, 4, 2], [6, 6, 6, 6, 5, 4, 3], [6, 6, 6, 6, 5, 4, 4], [6, 6, 6, 6, 5, 5, 4], [6, 6, 6, 6, 6, 5, 5],
];
/** Lanzadores espontáneos de 9 niveles (hechicero, oráculo). */
const ESPONTANEO: (number | null)[][] = [
  [null, 3], [null, 4], [null, 5], [null, 6, 3], [null, 6, 4], [null, 6, 5, 3], [null, 6, 6, 4], [null, 6, 6, 5, 3], [null, 6, 6, 6, 4], [null, 6, 6, 6, 5, 3],
  [null, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 6, 4],
  [null, 6, 6, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 6, 6, 6, 6, 6],
];
const ESPONTANEO_CONOCIDOS: (number | null)[][] = [
  [4, 2], [5, 2], [5, 3], [6, 3, 1], [6, 4, 2], [7, 4, 2, 1], [7, 5, 3, 2], [8, 5, 3, 2, 1], [8, 5, 4, 3, 2], [9, 5, 4, 3, 2, 1],
  [9, 5, 5, 4, 3, 2], [9, 5, 5, 4, 3, 2, 1], [9, 5, 5, 4, 4, 3, 2], [9, 5, 5, 4, 4, 3, 2, 1], [9, 5, 5, 4, 4, 4, 3, 2],
  [9, 5, 5, 4, 4, 4, 3, 2, 1], [9, 5, 5, 4, 4, 4, 3, 3, 2], [9, 5, 5, 4, 4, 4, 3, 3, 2, 1], [9, 5, 5, 4, 4, 4, 3, 3, 3, 2], [9, 5, 5, 4, 4, 4, 3, 3, 3, 3],
];
/** Paladín y explorador: del 1 al 4, desde el nivel 4. */
const MEDIO: (number | null)[][] = [
  [], [], [], [null, 0], [null, 1], [null, 1], [null, 1, 0], [null, 1, 1], [null, 2, 1], [null, 2, 1, 0],
  [null, 2, 1, 1], [null, 2, 2, 1], [null, 3, 2, 1, 0], [null, 3, 2, 1, 1], [null, 3, 2, 2, 1],
  [null, 3, 3, 2, 1], [null, 4, 3, 2, 1], [null, 4, 3, 2, 2], [null, 4, 3, 3, 2], [null, 4, 4, 3, 3],
];

export const CLASES: Clase[] = [
  {
    clave: "barbaro", nombre: "Bárbaro", ingles: "Barbarian", dg: 12, rangos: 4, ataque: "alto", buenas: ["fort"], rapido: 1,
    rol: "Combatiente salvaje que se lanza a la pelea con una furia que le hace más fuerte y más duro.",
    alineamiento: "Cualquiera que no sea legal.",
    competencias: "Armas sencillas y marciales; armaduras ligeras e intermedias y escudos (salvo paveses).",
    habilidades: ["acrobacias", "trepar", "artesania", "trato-animales", "intimidar", ...con("naturaleza"), "percepcion", "montar", "supervivencia", "nadar"],
    rasgos: [
      R(1, "Movimiento rápido", "+10 pies a la velocidad con armadura ligera o intermedia y sin carga pesada (ya sumado).", "Fast movement"),
      R(1, "Furia", "Asaltos al día: 4 + mod. de Con, +2 por nivel a partir del 2. Entrar es acción gratuita. En furia: +4 a Fue y Con, +2 a Voluntad y −2 a la CA; no puede usar habilidades de Car, Des o Int (salvo Acrobacias, Intimidar, Montar y Volar) ni nada que pida paciencia o concentración, como lanzar conjuros. Al acabar queda fatigado el doble de asaltos de los que duró, y mientras lo esté no puede volver a entrar.", "Rage"),
      R(2, "Poder de furia", "Elige un poder de furia (otro en cada nivel par). Solo funcionan mientras está en furia.", "Rage power"),
      R(2, "Esquiva asombrosa", "No queda desprevenido ni pierde la Des a la CA contra atacantes invisibles (sí si está inmovilizado).", "Uncanny dodge"),
      ...serie(desde(3, 3), (n, i) => R(n, `Sentido de las trampas +${i + 1}`, i === 0 ? "+1 a Reflejos y de esquiva a la CA contra trampas. Sube 1 cada 3 niveles." : `El sentido de las trampas pasa a +${i + 1}.`, i === 0 ? "Trap sense" : undefined)),
      ...serie(desde(4, 2), (n) => R(n, "Poder de furia", "Otro poder de furia.")),
      R(5, "Esquiva asombrosa mejorada", "No se le puede flanquear, salvo un pícaro con 4 niveles más que los suyos de bárbaro.", "Improved uncanny dodge"),
      ...serie(desde(7, 3), (n, i) => R(n, `Reducción de daño ${i + 1}/—`, i === 0 ? "Resta 1 al daño de cada golpe o ataque (no al de energía). Sube 1 cada 3 niveles." : `La reducción de daño pasa a ${i + 1}/—.`, i === 0 ? "Damage reduction" : undefined)),
      R(11, "Furia mayor", "En furia, +6 a Fue y Con y +3 a Voluntad.", "Greater rage"),
      R(14, "Voluntad indomable", "En furia, +4 a Voluntad contra encantamientos (además del de la furia).", "Indomitable will"),
      R(17, "Furia incansable", "Ya no queda fatigado al acabar la furia.", "Tireless rage"),
      R(20, "Furia poderosa", "En furia, +8 a Fue y Con y +4 a Voluntad.", "Mighty rage"),
    ],
  },
  {
    clave: "bardo", nombre: "Bardo", ingles: "Bard", dg: 8, rangos: 6, ataque: "medio", buenas: ["ref", "vol"],
    rol: "Artista y erudito que sostiene al grupo con su música, su palabra y su magia.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas, espada larga, estoque, cachiporra, espada corta, arco corto y látigo; armaduras ligeras y escudos (salvo paveses). Con armadura ligera lanza sus conjuros sin fallo arcano.",
    habilidades: ["acrobacias", "tasacion", "enganar", "trepar", "artesania", "diplomacia", "disfrazarse", "escapismo", "intimidar", ...CONOCIMIENTOS, "linguistica", "percepcion", "interpretar", "profesion", "averiguar-intenciones", "juego-de-manos", "conocimiento-conjuros", "sigilo", "usar-objeto-magico"],
    rasgos: [
      R(1, "Conocimiento de bardo", "+½ nivel (mínimo +1) a todas las habilidades de Conocimiento (ya sumado), que puede usar sin entrenar.", "Bardic knowledge"),
      R(1, "Interpretación de bardo", "Asaltos al día: 4 + mod. de Car, +2 por nivel a partir del 2. Empezar una es acción estándar (de movimiento a nivel 7 y rápida a nivel 13); mantenerla, gratuita. Solo una a la vez.", "Bardic performance"),
      R(1, "Contracanción", "Los aliados a 30 pies pueden usar su prueba de Interpretar (sonora) en lugar de su salvación contra efectos sónicos o del lenguaje.", "Countersong"),
      R(1, "Distracción", "Como la contracanción, con una Interpretar visual, contra las ilusiones de pauta y de quimera.", "Distraction"),
      R(1, "Fascinar", "Hasta una criatura por cada 3 niveles, a 90 pies: Vol (CD 10 + ½ nivel + Car) o queda fascinada mientras dure. Cualquier amenaza evidente la libera.", "Fascinate"),
      R(1, "Inspirar valor +1", "Los aliados que le oyen ganan +1 contra hechizos y miedo y +1 al ataque y al daño con armas. Sube a +2 (nivel 5), +3 (11) y +4 (17).", "Inspire courage"),
      R(1, "Trucos", "Conjuros de nivel 0 que puede lanzar a voluntad.", "Cantrips"),
      R(2, "Interpretación versátil", "Elige un tipo de Interpretar: puede usar su bonificador en lugar de dos habilidades ligadas (canto: Engañar y Averiguar intenciones; oratoria: Diplomacia y Averiguar intenciones; danza: Acrobacias y Volar…). Otro tipo a los niveles 6, 10, 14 y 18.", "Versatile performance"),
      R(2, "Versado", "+4 a las salvaciones contra interpretaciones de bardo y efectos sónicos y del lenguaje.", "Well-versed"),
      ...serie(desde(3, 4), (n, i) => R(n, `Inspirar competencia +${i + 2}`, i === 0 ? "Un aliado a 30 pies gana +2 a una prueba de habilidad mientras le oiga. Sube 1 cada 4 niveles." : `El bonificador de Inspirar competencia pasa a +${i + 2}.`, i === 0 ? "Inspire competence" : undefined)),
      R(5, "Inspirar valor +2", "El bonificador de Inspirar valor pasa a +2."),
      R(5, "Maestro del saber 1/día", "Puede elegir 10 en cualquier Conocimiento en el que tenga rangos y, 1/día, elegir 20 (acción estándar). 2/día a nivel 11 y 3/día a nivel 17.", "Lore master"),
      R(6, "Sugestión", "A una criatura que tenga fascinada le hace una sugestión, como el conjuro (acción estándar; Vol CD 10 + ½ nivel + Car).", "Suggestion"),
      ...serie(desde(6, 4), (n, i) => R(n, "Interpretación versátil", `Otro tipo de Interpretar (el ${ORDINAL[i + 2]}).`)),
      R(8, "Canto fúnebre", "Los enemigos a 30 pies que le oyen quedan atemorizados mientras dure (miedo, sin salvación).", "Dirge of doom"),
      R(9, "Inspirar grandeza", "Él o un aliado a 30 pies (uno más cada 3 niveles a partir del 9) gana 2 DG (d10, con sus PG temporales y su Con), +2 al ataque y +1 a Fortaleza.", "Inspire greatness"),
      R(10, "Aprendiz de todo", "Puede usar cualquier habilidad aunque pida estar entrenado. A nivel 16 todas son de clase para él; a nivel 19 puede elegir 10 en cualquiera.", "Jack-of-all-trades"),
      R(11, "Inspirar valor +3", "El bonificador de Inspirar valor pasa a +3."),
      R(11, "Maestro del saber 2/día", "Puede elegir 20 dos veces al día."),
      R(12, "Interpretación sanadora", "Con 4 asaltos seguidos, él y los aliados a 30 pies que le ven y le oyen se curan como con curar heridas graves en grupo (nivel de lanzador = su nivel) y dejan de estar fatigados, indispuestos y atemorizados.", "Soothing performance"),
      R(14, "Melodía aterradora", "Los enemigos a 30 pies: Vol (CD 10 + ½ nivel + Car) o quedan asustados mientras le oigan; si la superan, son inmunes 24 horas.", "Frightening tune"),
      R(15, "Inspirar heroísmo", "Él o un aliado a 30 pies (uno más cada 3 niveles a partir del 15) gana +4 a las salvaciones y +4 de esquiva a la CA mientras le oiga.", "Inspire heroics"),
      R(17, "Inspirar valor +4", "El bonificador de Inspirar valor pasa a +4."),
      R(17, "Maestro del saber 3/día", "Puede elegir 20 tres veces al día."),
      R(18, "Sugestión en masa", "Como Sugestión, pero a todas las criaturas que tenga fascinadas a la vez.", "Mass suggestion"),
      R(20, "Interpretación mortal", "Un enemigo a 30 pies que le vea y le oiga un asalto completo: Vol (CD 10 + ½ nivel + Car) o muere. Si la supera, queda tambaleante 1d4 asaltos y es inmune 24 horas.", "Deadly performance"),
    ],
    magia: {
      lista: "br", atributo: "car",
      porDia: SEIS,
      conocidos: SEIS_CONOCIDOS,
    },
  },
  {
    clave: "clerigo", nombre: "Clérigo", ingles: "Cleric", dg: 8, rangos: 2, ataque: "medio", buenas: ["fort", "vol"],
    rol: "Sacerdote de un dios que cura, protege y castiga con la magia divina y la energía que canaliza.",
    alineamiento: "A un paso, como mucho, del de su dios.",
    competencias: "Armas sencillas y el arma predilecta de su dios; armaduras ligeras e intermedias y escudos (salvo paveses).",
    habilidades: ["tasacion", "artesania", "diplomacia", "sanar", ...con("arcano", "historia", "nobleza", "planos", "religion"), "linguistica", "profesion", "averiguar-intenciones", "conocimiento-conjuros"],
    rasgos: [
      R(1, "Aura", "Aura del alineamiento de su dios, que detectan los conjuros de detectar.", "Aura"),
      R(1, "Canalizar energía 1d6", "3 + mod. de Car veces al día, acción estándar: cura (o daña a muertos vivientes) 1d6 en un radio de 30 pies; con un dios malvado, al revés. Sube 1d6 cada 2 niveles. Vol mitad (CD 10 + ½ nivel + Car).", "Channel energy"),
      R(1, "Dominios", "Elige dos dominios de su dios. Cada uno da un poder a nivel 1 y otro más adelante (a nivel 6 u 8, según el dominio), y un conjuro de dominio extra al día por nivel de conjuro.", "Domains"),
      R(1, "Oraciones", "Conjuros de nivel 0 que puede lanzar a voluntad.", "Orisons"),
      R(1, "Lanzamiento espontáneo", "Cambia un conjuro preparado por un curar (o infligir) del mismo nivel o menor.", "Spontaneous casting"),
      ...serie(desde(3, 2, 19), (n, i) => R(n, `Canalizar energía ${i + 2}d6`, `Canalizar energía hace ${i + 2}d6.`)),
    ],
    magia: { lista: "cl", atributo: "sab", porDia: COMPLETO, extra: "+1 conjuro de dominio por nivel de conjuro (desde el 1)." },
  },
  {
    clave: "druida", nombre: "Druida", ingles: "Druid", dg: 8, rangos: 4, ataque: "medio", buenas: ["fort", "vol"],
    rol: "Guardián de la naturaleza que habla con las bestias, toma su forma y maneja la magia de la tierra.",
    alineamiento: "Neutral en algún eje: neutral bueno, legal neutral, neutral, caótico neutral o neutral maligno.",
    competencias: "Garrote, daga, dardo, bastón, cimitarra, guadaña, hoz, lanza corta, honda y lanza, y los ataques naturales de su forma salvaje; armaduras ligeras e intermedias y escudos, nunca de metal.",
    habilidades: ["trepar", "artesania", "volar", "trato-animales", "sanar", ...con("geografia", "naturaleza"), "percepcion", "profesion", "montar", "conocimiento-conjuros", "supervivencia", "nadar"],
    rasgos: [
      R(1, "Vínculo con la naturaleza", "Un compañero animal o un dominio (Aire, Animal, Tierra, Fuego, Plantas, Agua o Clima).", "Nature bond"),
      R(1, "Sentido de la naturaleza", "+2 a Conocimiento (naturaleza) y Supervivencia (ya sumado).", "Nature sense"),
      R(1, "Empatía salvaje", "Mejora la actitud de un animal como con Diplomacia: 1d20 + nivel + mod. de Car.", "Wild empathy"),
      R(1, "Oraciones", "Conjuros de nivel 0 que puede lanzar a voluntad.", "Orisons"),
      R(1, "Lanzamiento espontáneo", "Cambia un conjuro preparado por un convocar aliado natural del mismo nivel.", "Spontaneous casting"),
      R(1, "Prohibido: armadura de metal", "Pierde sus conjuros y aptitudes si lleva armadura o escudo de metal (y 24 horas después de quitárselo)."),
      R(2, "Zancada forestal", "Se mueve por maleza y espesura sin penalización ni daño (sí le frena la manipulada con magia).", "Woodland stride"),
      R(3, "Paso sin rastro", "No deja rastro en entornos naturales.", "Trackless step"),
      R(4, "Resistir la tentación de la naturaleza", "+4 a las salvaciones contra aptitudes sortílegas y sobrenaturales de feéricos y contra efectos de plantas.", "Resist nature's lure"),
      R(4, "Forma salvaje 1/día", "Se convierte en un animal Pequeño o Mediano (como forma bestial I) durante 1 hora por nivel. Un uso más cada 2 niveles y, a nivel 20, a voluntad. Con el nivel gana formas más grandes, de elemental y de planta.", "Wild shape"),
      R(6, "Forma salvaje 2/día", "Un uso más. También animales Menudos o Grandes (forma bestial II) y elementales Pequeños (cuerpo elemental I)."),
      R(8, "Forma salvaje 3/día", "Un uso más. También animales Diminutos o Enormes y bestias mágicas Pequeñas o Medianas (forma bestial III), elementales Medianos (cuerpo elemental II) y plantas Pequeñas o Medianas (forma vegetal I)."),
      R(9, "Inmunidad al veneno", "Inmune a todos los venenos.", "Venom immunity"),
      R(10, "Forma salvaje 4/día", "Un uso más. También elementales Grandes (cuerpo elemental III) y plantas Grandes (forma vegetal II)."),
      R(12, "Forma salvaje 5/día", "Un uso más. También elementales Enormes (cuerpo elemental IV) y plantas Enormes (forma vegetal III)."),
      R(13, "Mil caras", "A voluntad cambia de aspecto, como con alterar el propio aspecto.", "A thousand faces"),
      ...serie([14, 16, 18], (n, i) => R(n, `Forma salvaje ${i + 6}/día`, "Un uso más.")),
      R(15, "Cuerpo intemporal", "Ya no sufre los penalizadores a las características por la edad (sí gana los bonificadores) ni se le puede envejecer con magia.", "Timeless body"),
      R(20, "Forma salvaje a voluntad", "Sin límite de usos."),
    ],
    magia: { lista: "dr", atributo: "sab", porDia: COMPLETO, extra: "Si eligió un dominio, +1 conjuro de dominio por nivel de conjuro." },
  },
  {
    clave: "guerrero", nombre: "Guerrero", ingles: "Fighter", dg: 10, rangos: 2, ataque: "alto", buenas: ["fort"],
    rol: "Maestro de las armas y las armaduras, con más dotes de combate que nadie.",
    alineamiento: "Cualquiera.",
    competencias: "Todas las armas sencillas y marciales; todas las armaduras y escudos (también paveses).",
    habilidades: ["trepar", "artesania", "trato-animales", "intimidar", ...con("dungeons", "ingenieria"), "profesion", "montar", "supervivencia", "nadar"],
    rasgos: [
      R(1, "Dote adicional", "Una dote de combate más (otra en cada nivel par).", "Bonus feat"),
      ...serie(desde(2, 2), (n) => R(n, "Dote adicional", "Otra dote de combate.")),
      ...serie(desde(2, 4), (n, i) => R(n, `Valentía +${i + 1}`, i === 0 ? "+1 a Voluntad contra miedo. Sube 1 cada 4 niveles." : `La valentía pasa a +${i + 1}.`, i === 0 ? "Bravery" : undefined)),
      R(3, "Entrenamiento con armadura 1", "−1 al penalizador de armadura y +1 al máximo de Des de la armadura. Se mueve a velocidad normal con armadura intermedia. Sube cada 4 niveles, hasta 4.", "Armor training"),
      R(7, "Entrenamiento con armadura 2", "−2 al penalizador y +2 al máximo de Des. Velocidad normal también con armadura pesada."),
      ...serie([11, 15], (n, i) => R(n, `Entrenamiento con armadura ${i + 3}`, `−${i + 3} al penalizador de armadura y +${i + 3} al máximo de Des.`)),
      R(5, "Entrenamiento con armas 1", "Elige un grupo de armas: +1 a ataque y daño (y a la BMC) con ellas. A los niveles 9, 13 y 17 elige otro grupo y los que ya tenía suben +1.", "Weapon training"),
      ...serie([9, 13, 17], (n, i) => R(n, `Entrenamiento con armas ${i + 2}`, "Otro grupo de armas, a +1; los anteriores suben +1.")),
      R(19, "Dominio de la armadura", "Reducción de daño 5/— si lleva armadura o escudo.", "Armor mastery"),
      R(20, "Dominio de las armas", "Elige un arma: confirma los críticos sin tirar, su multiplicador sube 1 (×2 pasa a ×3) y no se la pueden quitar mientras la empuñe.", "Weapon mastery"),
    ],
  },
  {
    clave: "monje", nombre: "Monje", ingles: "Monk", dg: 8, rangos: 4, ataque: "medio", buenas: ["fort", "ref", "vol"], rapido: 3,
    rol: "Luchador sin armas ni armadura que convierte la disciplina del cuerpo y de la mente en poderes casi sobrenaturales.",
    alineamiento: "Cualquiera legal.",
    competencias: "Garrote, ballesta ligera y pesada, daga, hacha de mano, jabalina, kama, nunchaku, bastón, sai, lanza corta, espada corta, shuriken, siangham, honda y lanza; ni armaduras ni escudos (con ellos pierde la CA de monje, el movimiento rápido y la ráfaga).",
    habilidades: ["acrobacias", "trepar", "artesania", "escapismo", "intimidar", ...con("historia", "religion"), "percepcion", "interpretar", "profesion", "montar", "averiguar-intenciones", "sigilo", "nadar"],
    rasgos: [
      R(1, "Bonificador a la CA", "Sin armadura ni escudo y sin carga: suma su mod. de Sab a la CA y a la DMC, y +1 a nivel 4 y otro cada 4 niveles (ver la tabla).", "AC bonus"),
      R(1, "Ráfaga de golpes", "Con un ataque completo hace un ataque más con su mejor bonificador (y a nivel 8 otro con el segundo, a nivel 15 otro con el tercero), todos a −2 y con su nivel de monje como ataque base (ver la tabla). Solo con golpes sin armas o armas de monje.", "Flurry of blows"),
      R(1, "Golpe sin armas", "Golpe sin armas mejorado como dote adicional. Hace 1d6 (1d4 si es Pequeño), que sube con el nivel (ver la tabla), y suma toda la Fue con cualquier golpe. Cuenta como arma y no provoca.", "Unarmed strike"),
      R(1, "Puñetazo aturdidor", "Dote adicional: tantas veces al día como su nivel. Fort (CD 10 + ½ nivel + Sab) o aturdido 1 asalto. Puede elegir otros efectos: fatigado (nivel 4), indispuesto 1 minuto (8), tambaleante 1d6+1 asaltos (12), cegado o ensordecido para siempre (16) o paralizado 1d6+1 asaltos (20).", "Stunning Fist"),
      R(1, "Dote adicional", "Una dote de la lista del monje. Otra a los niveles 2, 6, 10, 14 y 18 (con más opciones a partir del 6 y del 10).", "Bonus feat"),
      ...serie([2, 6, 10, 14, 18], (n) => R(n, "Dote adicional", "Otra dote de la lista del monje.")),
      R(2, "Evasión", "Si supera Reflejos contra un efecto que hace la mitad de daño, no recibe nada (con armadura ligera o sin ella).", "Evasion"),
      R(3, "Movimiento rápido", "+10 pies a la velocidad sin armadura (ya sumado). Sube 10 pies cada 3 niveles (ver la tabla).", "Fast movement"),
      R(3, "Entrenamiento en maniobras", "Usa su nivel de monje como ataque base para la BMC (ya sumado).", "Maneuver training"),
      R(3, "Mente en calma", "+2 a las salvaciones contra encantamientos.", "Still mind"),
      R(4, "Reserva de ki", "½ nivel + mod. de Sab puntos al día. Sus golpes sin armas cuentan como mágicos. Gastar 1: un ataque más en la ráfaga, +4 de esquiva a la CA 1 asalto o +20 pies 1 asalto.", "Ki pool"),
      R(7, "Reserva de ki (hierro frío y plata)", "Sus golpes sin armas cuentan también como de hierro frío y de plata contra la reducción de daño."),
      R(10, "Reserva de ki (legal)", "Sus golpes sin armas cuentan también como legales contra la reducción de daño."),
      R(16, "Reserva de ki (adamantina)", "Sus golpes sin armas cuentan también como de adamantina contra la reducción de daño y la dureza."),
      R(4, "Caída lenta 20 pies", "Con una pared a mano, cae 20 pies menos. Sube 10 pies cada 2 niveles; a nivel 20, cualquier altura.", "Slow fall"),
      ...serie(desde(6, 2, 18), (n, i) => R(n, `Caída lenta ${30 + i * 10} pies`, `Con una pared a mano, cae ${30 + i * 10} pies menos.`)),
      R(20, "Caída lenta sin límite", "Con una pared a mano, cae desde cualquier altura sin daño."),
      R(5, "Salto alto", "+nivel a Acrobacias para saltar, siempre como con carrerilla; gastando 1 de ki, +20 en un salto.", "High jump"),
      R(5, "Pureza corporal", "Inmune a las enfermedades.", "Purity of body"),
      R(7, "Integridad corporal", "Acción estándar: gasta 2 de ki para curarse tantos PG como su nivel de monje.", "Wholeness of body"),
      R(9, "Evasión mejorada", "Como la evasión, y si falla la salvación recibe solo la mitad.", "Improved evasion"),
      R(11, "Cuerpo de diamante", "Inmune a los venenos.", "Diamond body"),
      R(12, "Paso abundante", "Gastando 2 de ki, se teletransporta como con puerta dimensional (nivel de lanzador = su nivel de monje).", "Abundant step"),
      R(13, "Alma de diamante", "Resistencia a conjuros 10 + su nivel de monje.", "Diamond soul"),
      R(15, "Palma temblorosa", "1/día, al acertar un golpe sin armas, hace vibrar el cuerpo del objetivo. Antes de que pasen tantos días como su nivel puede matarlo con una acción gratuita: Fort (CD 10 + ½ nivel + Sab) o muere. No sirve contra quien es inmune a los críticos.", "Quivering palm"),
      R(17, "Cuerpo intemporal", "Ya no sufre los penalizadores a las características por la edad (sí gana los bonificadores) ni se le puede envejecer con magia.", "Timeless body"),
      R(17, "Lengua del sol y la luna", "Puede hablar con cualquier criatura viva.", "Tongue of the sun and moon"),
      R(19, "Cuerpo vacío", "Gastando 3 de ki, pasa a estado etéreo 1 minuto, como con caminar etéreo.", "Empty body"),
      R(20, "Ser perfecto", "Pasa a ser un ajeno (no le afecta lo que solo afecta a humanoides) y gana reducción de daño 10/caótico.", "Perfect self"),
    ],
    tabla: {
      titulo: "Ráfaga, golpe y movimiento",
      columnas: [
        { titulo: "Ráfaga", valores: Array.from({ length: 20 }, (_, i) => rafaga(i + 1)) },
        { titulo: "Golpe", valores: Array.from({ length: 20 }, (_, i) => ["1d6", "1d8", "1d10", "2d6", "2d8", "2d10"][Math.floor((i + 1) / 4)]) },
        { titulo: "CA", valores: Array.from({ length: 20 }, (_, i) => `+${Math.floor((i + 1) / 4)}`) },
        { titulo: "Mov.", valores: Array.from({ length: 20 }, (_, i) => ((i + 1) < 3 ? "—" : `+${Math.floor((i + 1) / 3) * 10}`)) },
      ],
    },
  },
  {
    clave: "paladin", nombre: "Paladín", ingles: "Paladin", dg: 10, rangos: 2, ataque: "alto", buenas: ["fort", "vol"],
    rol: "Caballero sagrado que jura defender el bien y la ley: castiga el mal y sana con las manos.",
    alineamiento: "Legal bueno. Si deja de serlo o rompe su código, pierde sus poderes.",
    competencias: "Armas sencillas y marciales; todas las armaduras y escudos (salvo paveses).",
    habilidades: ["artesania", "diplomacia", "trato-animales", "sanar", ...con("nobleza", "religion"), "profesion", "montar", "averiguar-intenciones", "conocimiento-conjuros"],
    rasgos: [
      R(1, "Aura de bien", "Aura de bien de la fuerza de su nivel (la que ve detectar el bien).", "Aura of good"),
      R(1, "Detectar el mal", "A voluntad, como el conjuro.", "Detect evil"),
      R(1, "Castigar el mal 1/día", "Acción rápida contra un enemigo malvado a la vista: + mod. de Car al ataque y + nivel al daño (el doble en el primer golpe a muertos vivientes, ajenos malignos y dragones malignos), sus golpes superan la reducción de daño de esa criatura y gana + mod. de Car de desvío a la CA contra ella. Dura hasta que la criatura cae o el paladín descansa. Un uso más cada 3 niveles.", "Smite evil"),
      ...serie(desde(4, 3), (n, i) => R(n, `Castigar el mal ${i + 2}/día`, "Un uso más al día.")),
      R(2, "Gracia divina", "Suma su mod. de Car a todas las salvaciones (ya sumado).", "Divine grace"),
      R(2, "Imposición de manos", "½ nivel + mod. de Car veces al día: con un toque cura 1d6 por cada 2 niveles (acción rápida si es a sí mismo; estándar si es a otro). Contra un muerto viviente, con un ataque de toque, le hace ese daño sin salvación.", "Lay on hands"),
      R(3, "Aura de valor", "Inmune al miedo; los aliados a 10 pies, +4 contra miedo.", "Aura of courage"),
      R(3, "Salud divina", "Inmune a las enfermedades.", "Divine health"),
      R(3, "Merced", "Elige una merced: su imposición de manos además quita fatigado, atemorizado o indispuesto. Otra cada 3 niveles, con más estados: atontado, enfermo o tambaleante (desde el 6); maldito, exhausto, asustado, mareado o envenenado (desde el 9); cegado, ensordecido, paralizado o aturdido (desde el 12).", "Mercy"),
      ...serie(desde(6, 3, 18), (n) => R(n, "Merced", "Otra merced.")),
      R(4, "Canalizar energía positiva", "Gastando dos usos de imposición de manos, canaliza energía positiva como un clérigo de su nivel.", "Channel positive energy"),
      R(4, "Conjuros", "Empieza a lanzar conjuros divinos (Car), con nivel de lanzador = su nivel − 3.", "Spells"),
      R(5, "Vínculo divino", "Elige: un espíritu que, como acción estándar, da a su arma +1 durante 1 minuto (+1 más cada 3 niveles, hasta +6, que puede cambiar por propiedades como sagrada), 1/día y otra vez cada 4 niveles; o una montura leal que crece con él.", "Divine bond"),
      R(8, "Aura de determinación", "Inmune a los hechizos; los aliados a 10 pies, +4 contra ellos.", "Aura of resolve"),
      R(11, "Aura de justicia", "Gastando dos usos de castigar el mal, da castigar el mal (con sus bonificadores) a todos los aliados a 10 pies hasta el principio de su siguiente turno.", "Aura of justice"),
      R(14, "Aura de fe", "Sus armas cuentan como de alineamiento bueno contra la reducción de daño, y las de los aliados a 10 pies también.", "Aura of faith"),
      R(17, "Aura de rectitud", "Reducción de daño 5/maligno e inmune a las compulsiones; los aliados a 10 pies, +4 contra ellas.", "Aura of righteousness"),
      R(20, "Campeón sagrado", "Reducción de daño 10/maligno. Si al castigar el mal golpea a un ajeno maligno, además lo destierra (como destierro, con su nivel de lanzador). La imposición de manos y canalizar energía curan siempre el máximo.", "Holy champion"),
    ],
    magia: { lista: "pa", atributo: "car", porDia: MEDIO },
  },
  {
    clave: "explorador", nombre: "Explorador", ingles: "Ranger", dg: 10, rangos: 6, ataque: "alto", buenas: ["fort", "ref"],
    rol: "Cazador y rastreador de las tierras salvajes, letal contra los enemigos que conoce bien.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas y marciales; armaduras ligeras e intermedias y escudos (salvo paveses).",
    habilidades: ["trepar", "artesania", "trato-animales", "sanar", "intimidar", ...con("dungeons", "geografia", "naturaleza"), "percepcion", "profesion", "montar", "conocimiento-conjuros", "sigilo", "supervivencia", "nadar"],
    rasgos: [
      R(1, "Enemigo predilecto", "Elige un tipo de criatura: +2 a ataque y daño, y a Engañar, Conocimiento, Percepción, Averiguar intenciones y Supervivencia contra ella. A los niveles 5, 10, 15 y 20 elige otro y uno de los que ya tiene sube +2.", "Favored enemy"),
      ...serie(desde(5, 5), (n, i) => R(n, `Enemigo predilecto (${ORDINAL[i + 2]})`, "Otro enemigo predilecto, a +2; uno de los que ya tiene sube +2.")),
      R(1, "Rastrear", "+½ nivel (mínimo +1) a Supervivencia para seguir rastros.", "Track"),
      R(1, "Empatía salvaje", "Mejora la actitud de un animal como con Diplomacia: 1d20 + nivel + mod. de Car.", "Wild empathy"),
      R(2, "Estilo de combate", "Arquería o combate con dos armas: una dote del estilo sin cumplir los requisitos. Otra a los niveles 6, 10, 14 y 18, con más opciones a partir del 6 y del 10.", "Combat style feat"),
      ...serie(desde(6, 4), (n) => R(n, "Estilo de combate", "Otra dote de su estilo.")),
      R(3, "Aguante", "Dote adicional: +4 a pruebas para resistir el cansancio; duerme con armadura intermedia.", "Endurance"),
      R(3, "Terreno predilecto", "Elige un terreno: +2 a iniciativa y a Conocimiento (geografía), Percepción, Sigilo y Supervivencia en él, y no deja rastro. A los niveles 8, 13 y 18 elige otro y uno de los que ya tiene sube +2.", "Favored terrain"),
      ...serie([8, 13, 18], (n, i) => R(n, `Terreno predilecto (${ORDINAL[i + 2]})`, "Otro terreno predilecto, a +2; uno de los que ya tiene sube +2.")),
      R(4, "Vínculo de cazador", "Un compañero animal, o compartir con los aliados la mitad del bonificador de enemigo predilecto.", "Hunter's bond"),
      R(4, "Conjuros", "Empieza a lanzar conjuros divinos (Sab), con nivel de lanzador = su nivel − 3.", "Spells"),
      R(7, "Zancada forestal", "Se mueve por maleza y espesura sin penalización ni daño.", "Woodland stride"),
      R(8, "Rastreador veloz", "Sigue rastros a su velocidad normal sin penalizador, y al doble con −10.", "Swift tracker"),
      R(9, "Evasión", "Si supera Reflejos contra un efecto que hace la mitad de daño, no recibe nada (con armadura ligera o intermedia).", "Evasion"),
      R(11, "Presa", "Acción estándar: marca a un enemigo predilecto a la vista como su presa (una a la vez). Para rastrearla puede elegir 10 y moverse a su velocidad; contra ella, +2 al ataque y los críticos se confirman solos.", "Quarry"),
      R(12, "Camuflaje", "Puede usar Sigilo en sus terrenos predilectos aunque no tenga dónde esconderse.", "Camouflage"),
      R(16, "Evasión mejorada", "Como la evasión, y si falla la salvación recibe solo la mitad.", "Improved evasion"),
      R(17, "Esconderse a plena vista", "En sus terrenos predilectos puede usar Sigilo aunque le estén mirando.", "Hide in plain sight"),
      R(19, "Presa mejorada", "Marca la presa con una acción gratuita, puede elegir 20 para rastrearla y el bonificador al ataque contra ella sube a +4.", "Improved quarry"),
      R(20, "Cazador maestro", "Rastrea siempre a su velocidad. Acción estándar: un ataque contra un enemigo predilecto; si acierta, Fort (CD 10 + ½ nivel + Sab) o muere (o queda inconsciente, si lo prefiere). 1/día por tipo de enemigo predilecto.", "Master hunter"),
    ],
    magia: { lista: "ex", atributo: "sab", porDia: MEDIO },
  },
  {
    clave: "picaro", nombre: "Pícaro", ingles: "Rogue", dg: 8, rangos: 8, ataque: "medio", buenas: ["ref"],
    rol: "Especialista en sigilo, trampas y engaños que remata a quien baja la guardia con ataques furtivos.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas, ballesta de mano, estoque, cachiporra, arco corto y espada corta; armaduras ligeras.",
    habilidades: ["acrobacias", "tasacion", "enganar", "trepar", "artesania", "diplomacia", "inutilizar-mecanismo", "disfrazarse", "escapismo", "intimidar", ...con("dungeons", "local"), "linguistica", "percepcion", "interpretar", "profesion", "averiguar-intenciones", "juego-de-manos", "sigilo", "nadar", "usar-objeto-magico"],
    rasgos: [
      R(1, "Ataque furtivo +1d6", "+1d6 al daño contra quien esté desprevenido, sin Des a la CA o flanqueado por él (a distancia, solo a 30 pies o menos). Sube 1d6 cada 2 niveles.", "Sneak attack"),
      ...serie(desde(3, 2, 19), (n, i) => R(n, `Ataque furtivo +${i + 2}d6`, `El ataque furtivo sube a ${i + 2}d6.`)),
      R(1, "Encontrar trampas", "+½ nivel (mínimo +1) a Percepción para encontrar trampas y a Inutilizar mecanismo; puede desactivar trampas mágicas.", "Trapfinding"),
      R(2, "Evasión", "Si supera Reflejos contra un efecto que hace la mitad de daño, no recibe nada (con armadura ligera o sin ella).", "Evasion"),
      R(2, "Talento de pícaro", "Elige un talento (otro en cada nivel par).", "Rogue talent"),
      ...serie(desde(4, 2), (n) => R(n, "Talento de pícaro", "Otro talento.")),
      ...serie(desde(3, 3), (n, i) => R(n, `Sentido de las trampas +${i + 1}`, i === 0 ? "+1 a Reflejos y de esquiva a la CA contra trampas. Sube 1 cada 3 niveles." : `El sentido de las trampas pasa a +${i + 1}.`, i === 0 ? "Trap sense" : undefined)),
      R(4, "Esquiva asombrosa", "No queda desprevenido ni pierde la Des a la CA contra atacantes invisibles (sí si está inmovilizado).", "Uncanny dodge"),
      R(8, "Esquiva asombrosa mejorada", "No se le puede flanquear, salvo un pícaro con 4 niveles más que los suyos.", "Improved uncanny dodge"),
      R(10, "Talentos avanzados", "Desde ahora puede elegir talentos avanzados en lugar de talentos.", "Advanced talents"),
      R(20, "Golpe maestro", "Cuando hace daño de ataque furtivo, puede además dormir (1d4 horas), paralizar (2d6 asaltos) o matar al objetivo: Fort (CD 10 + ½ nivel + Int) lo evita. A una misma criatura, una vez cada 24 horas.", "Master strike"),
    ],
  },
  {
    clave: "pistolero", nombre: "Pistolero", ingles: "Gunslinger", libro: "Combate definitivo", dg: 10, rangos: 4, ataque: "alto", buenas: ["fort", "ref"],
    rol: "Tirador con armas de fuego que vive de sus agallas y de sus hazañas.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas y marciales, todas las armas de fuego y armadura ligera.",
    habilidades: ["acrobacias", "enganar", "trepar", "artesania", "trato-animales", "sanar", "intimidar", ...con("ingenieria", "local"), "percepcion", "profesion", "montar", "juego-de-manos", "supervivencia", "nadar"],
    rasgos: [
      R(1, "Armero", "Empieza con un trabuco, un mosquete o una pistola, a elegir. Está maltrecha: solo él sabe usarla bien (para los demás cuenta como rota) y solo se vende como chatarra (4d10 po). Dote adicional: Armero de armas de fuego.", "Gunsmith"),
      R(1, "Agallas (grit)", "Empieza cada día con tantos puntos como su mod. de Sab (mínimo 1), que es también el máximo. Recupera 1 al confirmar un crítico o dar el golpe de gracia con un arma de fuego en combate (no contra indefensos, desprevenidos ni criaturas con menos DG que la mitad de su nivel)."),
      R(1, "Hazañas", "Gastando agallas (o con solo tenerlas) hace hazañas: tres a nivel 1 y tres más a los niveles 3, 7, 11, 15 y 19.", "Deeds"),
      R(1, "Hazaña: Tiro certero (Deadeye)", "Más allá del primer incremento de distancia, gasta 1 de agallas por incremento para atacar contra la CA de toque (sigue el −2 por incremento)."),
      R(1, "Hazaña: Esquiva del pistolero (Gunslinger's Dodge)", "Si le atacan a distancia, gasta 1 de agallas como acción inmediata: se mueve 5 pies (+2 a la CA contra ese ataque; provoca) o se tira al suelo (+4). Con armadura ligera o intermedia y carga ligera."),
      R(1, "Hazaña: Desencasquillar (Quick Clear)", "Con al menos 1 de agallas, quita la condición de roto por encasquillamiento a su arma de fuego como acción estándar, o de movimiento gastando 1."),
      R(2, "Ágil +1", "+1 de esquiva a la CA con armadura ligera o sin armadura (ya sumado a la CA de toque y a la DMC). Sube 1 cada 4 niveles.", "Nimble"),
      ...serie(desde(6, 4), (n, i) => R(n, `Ágil +${i + 2}`, `El bonificador de esquiva pasa a +${i + 2}.`)),
      R(3, "Hazaña: Iniciativa del pistolero", "Con al menos 1 de agallas, +2 a la iniciativa; con Desenvainado rápido, saca un arma de fuego al tirar iniciativa."),
      R(3, "Hazaña: Culatazo (Pistol-Whip)", "1 de agallas, acción estándar: golpe cuerpo a cuerpo con el arma de fuego, 1d6 contundente (1d10 si es de dos manos), crítico ×2. Si acierta, puede derribar como acción gratuita."),
      R(3, "Hazaña: Disparo útil (Utility Shot)", "Con al menos 1 de agallas, al disparar: reventar una cerradura, apartar 15 pies un objeto Diminuto o menor, o cortar una hemorragia apoyando el cañón caliente (sin tirada, gasta el disparo)."),
      R(4, "Dote adicional", "Una dote de combate o de agallas (otra cada 4 niveles).", "Bonus feat"),
      ...serie(desde(8, 4), (n) => R(n, "Dote adicional", "Otra dote de combate o de agallas.")),
      R(5, "Entrenamiento con armas de fuego 1", "Elige un tipo (trabuco, mosquete, pistola…): suma su mod. de Des al daño con él, y al encasquillarse su valor de fallo sube 2 en vez de 4. Otro tipo a los niveles 9, 13 y 17.", "Gun training"),
      ...serie([9, 13, 17], (n, i) => R(n, `Entrenamiento con armas de fuego ${i + 2}`, "Otro tipo de arma de fuego.")),
      R(7, "Hazaña: Disparo concentrado (Dead Shot)", "1 de agallas, ataque completo: un solo disparo con tantas tiradas de ataque como ataques tenga. Si acierta alguna, impacta, y cada acierto de más suma otro dado de daño del arma."),
      R(7, "Hazaña: Disparo de aviso (Startling Shot)", "Con al menos 1 de agallas, acción estándar: falla a propósito contra una criatura, que queda desprevenida hasta el principio de su siguiente turno."),
      R(7, "Hazaña: Apuntar (Targeting)", "1 de agallas, ataque completo: un solo disparo a una parte del cuerpo: brazos (suelta lo que lleve), cabeza (confuso 1 asalto), piernas (derribado), torso (amenaza crítico con 19-20) o alas (Volar CD 20 o cae)."),
      R(11, "Hazaña: Herida sangrante (Bleeding Wound)", "Al acertar, 1 de agallas (acción gratuita): sangrado igual a su mod. de Des; o 2 de agallas: 1 punto de sangrado de Fue, Des o Con."),
      R(11, "Hazaña: Carga experta (Expert Loading)", "Si su arma se encasquilla, 1 de agallas evita que explote (se queda rota)."),
      R(11, "Hazaña: Recarga relámpago (Lightning Reload)", "Con al menos 1 de agallas, recarga un cañón como acción rápida una vez por asalto (gratuita con Recarga rápida o cartuchos), sin provocar."),
      R(15, "Hazaña: Evasivo (Evasive)", "Con al menos 1 de agallas, tiene evasión, esquiva asombrosa y esquiva asombrosa mejorada."),
      R(15, "Hazaña: Disparo amenazador (Menacing Shot)", "1 de agallas, un disparo al aire: los vivos a 30 pies, Vol (CD 10 + ½ nivel + Sab) o asustados, como con el conjuro miedo."),
      R(15, "Hazaña: Suerte del pistolero (Slinger's Luck)", "Repite una salvación (2 de agallas) o una prueba de habilidad (1), y se queda con la segunda tirada."),
      R(19, "Hazaña: Engañar a la muerte (Cheat Death)", "Al bajar a 0 PG o menos, gasta todas sus agallas (mínimo 1) y se queda en 1 PG."),
      R(19, "Hazaña: Disparo de muerte (Death's Shot)", "1 de agallas, al confirmar un crítico: Fort (CD 10 + ½ nivel + Des) o muere."),
      R(19, "Hazaña: Disparo aturdidor (Stunning Shot)", "2 de agallas, al acertar: Fort (CD 10 + ½ nivel + Sab) o aturdido 1 asalto."),
      R(20, "Agallas verdaderas", "Elige dos hazañas que cuesten agallas: le cuestan 1 menos (mínimo 0, aunque necesita tener al menos 1).", "True grit"),
    ],
  },
  {
    clave: "hechicero", nombre: "Hechicero", ingles: "Sorcerer", dg: 6, rangos: 2, ataque: "bajo", buenas: ["vol"],
    rol: "Lanzador de conjuros arcanos innatos, que le vienen de la sangre de algún antepasado extraordinario.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas; ninguna armadura ni escudo (estorban sus conjuros).",
    habilidades: ["tasacion", "enganar", "artesania", "volar", "intimidar", ...con("arcano"), "profesion", "conocimiento-conjuros", "usar-objeto-magico"],
    rasgos: [
      R(1, "Linaje", "Elige un linaje: da una habilidad de clase más, poderes (niveles 1, 3, 9, 15 y 20), un conjuro conocido más en cada nivel impar desde el 3 y una dote de su lista a los niveles 7, 13 y 19.", "Bloodline"),
      R(1, "Trucos", "Conjuros de nivel 0 que puede lanzar a voluntad.", "Cantrips"),
      R(1, "Prescindir de materiales", "Dote adicional: no necesita componentes materiales baratos.", "Eschew Materials"),
      ...serie([3, 9, 15], (n) => R(n, "Poder de linaje", "Un poder nuevo de su linaje.", "Bloodline power")),
      R(20, "Poder de linaje", "El último poder de su linaje, el más fuerte.", "Bloodline power"),
      ...serie(desde(3, 2, 19), (n, i) => R(n, "Conjuro de linaje", `Aprende el conjuro de nivel ${i + 1} de su linaje, además de los que conoce.`, "Bloodline spell")),
      ...serie([7, 13, 19], (n) => R(n, "Dote de linaje", "Una dote de la lista de su linaje.", "Bloodline feat")),
    ],
    magia: {
      lista: "ar", atributo: "car",
      porDia: ESPONTANEO,
      conocidos: ESPONTANEO_CONOCIDOS,
    },
  },
  {
    clave: "mago", nombre: "Mago", ingles: "Wizard", dg: 6, rangos: 2, ataque: "bajo", buenas: ["vol"],
    rol: "Estudioso de la magia arcana que prepara sus conjuros cada día a partir de su libro.",
    alineamiento: "Cualquiera.",
    competencias: "Garrote, daga, ballesta ligera y pesada y bastón; ninguna armadura ni escudo (estorban sus conjuros).",
    habilidades: ["tasacion", "artesania", "volar", ...CONOCIMIENTOS, "linguistica", "profesion", "conocimiento-conjuros"],
    rasgos: [
      R(1, "Vínculo arcano", "Un familiar o un objeto vinculado (que permite lanzar 1/día un conjuro de su libro sin prepararlo).", "Arcane bond"),
      R(1, "Escuela arcana", "Especialista en una escuela (poderes a nivel 1 y otro a nivel 6 u 8, y un conjuro extra al día de ella) a cambio de dos escuelas opuestas, o universalista.", "Arcane school"),
      R(1, "Trucos", "Conjuros de nivel 0 que puede preparar y lanzar a voluntad.", "Cantrips"),
      R(1, "Escribir pergamino", "Dote adicional: puede hacer pergaminos.", "Scribe Scroll"),
      R(1, "Libro de conjuros", "Empieza con todos los trucos y 3 + mod. de Int conjuros de nivel 1. Aprende 2 más por nivel.", "Spellbook"),
      R(5, "Dote adicional", "Una dote metamágica, de creación de objetos o Dominio de conjuro. Otra a los niveles 10, 15 y 20.", "Bonus feat"),
      ...serie([10, 15, 20], (n) => R(n, "Dote adicional", "Otra dote metamágica, de creación de objetos o Dominio de conjuro.")),
    ],
    magia: { lista: "ar", atributo: "int", porDia: COMPLETO, extra: "+1 conjuro de su escuela por nivel de conjuro si es especialista." },
  },
  /* ------------------------------------------- Guía del jugador avanzada -- */
  {
    clave: "alquimista", nombre: "Alquimista", ingles: "Alchemist", libro: "Guía del jugador avanzada", dg: 8, rangos: 4, ataque: "medio", buenas: ["fort", "ref"],
    rol: "Experimentador que destila su magia en extractos, lanza bombas y se transforma con mutágenos.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas y bombas; armaduras ligeras.",
    habilidades: ["tasacion", "artesania", "inutilizar-mecanismo", "volar", "sanar", ...con("arcano", "naturaleza"), "percepcion", "profesion", "juego-de-manos", "conocimiento-conjuros", "supervivencia", "usar-objeto-magico"],
    rasgos: [
      R(1, "Alquimia", "+nivel a Artesanía (alquimia) e identifica pociones al tocarlas. Prepara extractos de su libro de fórmulas (1 minuto cada uno; duran un día): al bebérselos funcionan como el conjuro, con su nivel como nivel de lanzador. Solo le sirven a él.", "Alchemy"),
      R(1, "Bombas 1d6", "Nivel + mod. de Int al día. Acción estándar (provoca): arma arrojadiza a 20 pies contra la CA de toque. Impacto: 1d6 + mod. de Int de fuego; salpicadura alrededor: el daño mínimo (Ref mitad, CD 10 + ½ nivel + Int). Sube 1d6 cada 2 niveles.", "Bomb"),
      ...serie(desde(3, 2, 19), (n, i) => R(n, `Bombas ${i + 2}d6`, `El impacto de sus bombas hace ${i + 2}d6.`)),
      R(1, "Elaborar poción", "Dote adicional: hace pociones de las fórmulas que conoce (hasta nivel 3).", "Brew Potion"),
      R(1, "Mutágeno", "Prepara una dosis en 1 hora (solo una a la vez). Al bebérsela (acción estándar): +2 de armadura natural y +4 a Fue, Des o Con, con −2 a Int, Sab o Car respectivamente, durante 10 minutos por nivel.", "Mutagen"),
      R(1, "Lanzar cualquier cosa", "Dote adicional: sin penalizador con armas improvisadas a distancia y +1 al ataque con armas de salpicadura. Suma su mod. de Int al daño de las armas de salpicadura.", "Throw Anything"),
      R(2, "Descubrimiento", "Elige un descubrimiento: bombas especiales, mutágenos mejores, infusiones para que otros beban sus extractos… Otro en cada nivel par hasta el 18.", "Discovery"),
      ...serie(desde(4, 2, 18), (n) => R(n, "Descubrimiento", "Otro descubrimiento.")),
      R(2, "Resistencia al veneno +2", "+2 a las salvaciones contra veneno; +4 a nivel 5, +6 a nivel 8 e inmune a nivel 10.", "Poison resistance"),
      R(5, "Resistencia al veneno +4", "+4 contra veneno."),
      R(8, "Resistencia al veneno +6", "+6 contra veneno."),
      R(10, "Inmunidad al veneno", "Inmune a todos los venenos.", "Poison immunity"),
      R(2, "Uso de venenos", "Nunca se envenena por accidente al aplicar veneno a un arma.", "Poison use"),
      R(3, "Alquimia rápida", "Hace objetos alquímicos en la mitad de tiempo y aplica veneno a un arma como acción de movimiento.", "Swift alchemy"),
      R(6, "Envenenar rápido", "Aplica veneno a un arma como acción rápida.", "Swift poisoning"),
      R(14, "Mutágeno persistente", "Su mutágeno dura 1 hora por nivel.", "Persistent mutagen"),
      R(18, "Alquimia instantánea", "Hace un objeto alquímico con una acción de asalto completo y aplica veneno como acción inmediata.", "Instant alchemy"),
      R(20, "Gran descubrimiento", "Aprende dos descubrimientos y, además, uno de los grandes, los más poderosos.", "Grand discovery"),
    ],
    magia: { lista: "al", atributo: "int", porDia: SEIS, titulo: "Extractos", extra: "Libro de fórmulas: empieza con 2 de nivel 1 + mod. de Int y apunta una nueva cada nivel." },
  },
  {
    clave: "bruja", nombre: "Bruja", ingles: "Witch", libro: "Guía del jugador avanzada", dg: 6, rangos: 2, ataque: "bajo", buenas: ["vol"],
    rol: "Lanzadora arcana que recibe su poder de un patrón misterioso a través de su familiar, y que maldice con sus maleficios.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas; ninguna armadura ni escudo (estorban sus conjuros).",
    habilidades: ["artesania", "volar", "sanar", "intimidar", ...con("arcano", "historia", "naturaleza", "planos"), "profesion", "conocimiento-conjuros", "usar-objeto-magico"],
    rasgos: [
      R(1, "Familiar de bruja", "Un familiar (como el del mago) que guarda sus conjuros: los prepara cada día comunicándose con él, como un mago con su libro. Empieza con todos los trucos y 3 + mod. de Int conjuros de nivel 1, y aprende 2 más por nivel.", "Witch's familiar"),
      R(1, "Patrón", "Un patrón misterioso (agilidad, animales, elementos, invierno, sombra, transformación…) que le enseña un conjuro más al nivel 2 y cada dos niveles.", "Patron"),
      ...serie(desde(2, 2, 18), (n, i) => R(n, "Conjuro de patrón", `Su familiar aprende el conjuro de nivel ${i + 1} de su patrón.`, i === 0 ? "Patron spell" : undefined)),
      R(1, "Trucos", "Conjuros de nivel 0 que puede preparar y lanzar a voluntad.", "Cantrips"),
      R(1, "Maleficio", "Elige un maleficio (mal de ojo, sueño, curación, buena fortuna, caldero, vuelo…). Usarlo es acción estándar; CD 10 + ½ nivel + Int. Otro en cada nivel par.", "Hex"),
      ...serie(desde(2, 2), (n) => R(n, "Maleficio", "Otro maleficio.")),
      R(10, "Maleficio mayor", "Desde ahora puede elegir maleficios mayores en lugar de maleficios.", "Major hex"),
      R(18, "Gran maleficio", "Desde ahora puede elegir grandes maleficios.", "Grand hex"),
    ],
    magia: { lista: "bj", atributo: "int", porDia: COMPLETO },
  },
  {
    clave: "caballero", nombre: "Caballero", ingles: "Cavalier", libro: "Guía del jugador avanzada", dg: 10, rangos: 4, ataque: "alto", buenas: ["fort"],
    rol: "Jinete al servicio de una orden, que reta a sus enemigos y dirige a sus aliados en la batalla.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas y marciales; todas las armaduras y escudos (salvo paveses).",
    habilidades: ["enganar", "trepar", "artesania", "diplomacia", "trato-animales", "intimidar", "profesion", "montar", "averiguar-intenciones", "nadar"],
    rasgos: [
      R(1, "Desafío 1/día", "Acción rápida contra un enemigo a la vista: + nivel al daño cuerpo a cuerpo contra él, y −2 a la CA contra los demás. Dura hasta que el enemigo cae o acaba el combate. Su orden le añade otro efecto. Un uso más cada 3 niveles.", "Challenge"),
      ...serie(desde(4, 3), (n, i) => R(n, `Desafío ${i + 2}/día`, "Un uso más al día.")),
      R(1, "Montura", "Una montura leal (caballo, poni, lobo…) que funciona como el compañero animal de un druida de su nivel, entrenada para el combate y competente con armadura ligera.", "Mount"),
      R(1, "Orden", "Jura una orden (de la Cocatriz, del Dragón, del León, del Escudo, de la Estrella o de la Espada): le da habilidades de clase, un efecto más para su desafío y aptitudes a los niveles 2, 8 y 15, a cambio de cumplir sus edictos.", "Order"),
      ...serie([2, 8, 15], (n) => R(n, "Aptitud de orden", "La aptitud de su orden de este nivel.", "Order ability")),
      R(1, "Táctico", "Una dote de trabajo en equipo adicional. Acción estándar: se la da a los aliados a 30 pies que le ven y le oyen durante 3 asaltos + 1 por cada 2 niveles. 1/día, uno más a los niveles 5, 10, 15 y 20.", "Tactician"),
      R(3, "Carga del caballero", "Montado, +4 en vez de +2 al ataque al cargar, y no sufre el −2 a la CA después.", "Cavalier's charge"),
      R(4, "Adiestrador experto", "+½ nivel a Trato con animales con monturas, y las adiestra más deprisa.", "Expert trainer"),
      R(5, "Estandarte", "Con su estandarte a la vista, los aliados a 60 pies ganan +2 contra miedo y +1 al ataque al cargar. Sube +1 a los niveles 10, 15 y 20.", "Banner"),
      R(6, "Dote adicional", "Una dote de combate. Otra a los niveles 12 y 18.", "Bonus feat"),
      ...serie([12, 18], (n) => R(n, "Dote adicional", "Otra dote de combate.")),
      R(9, "Gran táctico", "Otra dote de trabajo en equipo, y Táctico pasa a ser acción rápida.", "Greater tactician"),
      R(11, "Carga poderosa", "Montado, al cargar dobla el rango de amenaza de su arma y, si acierta, puede embestir, desarmar, romper el arma o derribar gratis y sin provocar.", "Mighty charge"),
      R(12, "Desafío exigente", "Si el enemigo desafiado está a su alcance, tiene −2 a la CA contra los demás.", "Demanding challenge"),
      R(14, "Gran estandarte", "El estandarte da también +2 contra hechizos y compulsiones. Ondeándolo (acción estándar), un aliado repite una salvación contra un efecto que le afecte (1/día cada uno).", "Greater banner"),
      R(17, "Maestro táctico", "Otra dote de trabajo en equipo, y Táctico da dos de sus dotes a la vez.", "Master tactician"),
      R(20, "Carga suprema", "Montado, la carga hace el doble de daño (el triple con lanza de caballería). Si confirma un crítico, el enemigo queda aturdido 1d4 asaltos (Vol CD 10 + su ataque base: tambaleante).", "Supreme charge"),
    ],
  },
  {
    clave: "inquisidor", nombre: "Inquisidor", ingles: "Inquisitor", libro: "Guía del jugador avanzada", dg: 8, rangos: 6, ataque: "medio", buenas: ["fort", "vol"],
    rol: "Cazador de los enemigos de su fe, que mezcla magia divina, intuición y juicios implacables.",
    alineamiento: "A un paso, como mucho, del de su dios.",
    competencias: "Armas sencillas, ballesta de mano, arco largo, ballesta de repetición, arco corto y el arma predilecta de su dios; armaduras ligeras e intermedias y escudos (salvo paveses).",
    habilidades: ["enganar", "trepar", "artesania", "diplomacia", "disfrazarse", "sanar", "intimidar", ...con("arcano", "dungeons", "naturaleza", "planos", "religion"), "percepcion", "profesion", "montar", "averiguar-intenciones", "conocimiento-conjuros", "sigilo", "supervivencia", "nadar"],
    rasgos: [
      R(1, "Dominio", "Un dominio de su dios (o una inquisición): sus poderes, con su nivel como nivel de clérigo, pero sin conjuros de dominio.", "Domain"),
      R(1, "Juicio 1/día", "Acción rápida: pronuncia un juicio que dura todo el combate, con un bonificador sagrado que sube con el nivel: destrucción (daño), curación (curación rápida), justicia (ataque), perforación (contra la RC), protección (CA), pureza (salvaciones), resiliencia (RD), resistencia (a una energía) o castigo (sus armas superan la RD). Puede cambiarlo con otra acción rápida. Un uso más cada 3 niveles.", "Judgment"),
      ...serie(desde(4, 3), (n, i) => R(n, `Juicio ${i + 2}/día`, "Un uso más al día.")),
      R(1, "Saber sobre monstruos", "Suma su mod. de Sab a las pruebas de Conocimiento para identificar criaturas y sus puntos débiles.", "Monster lore"),
      R(1, "Oraciones", "Conjuros de nivel 0 que puede lanzar a voluntad.", "Orisons"),
      R(1, "Mirada severa", "+½ nivel (mínimo +1) a Intimidar y Averiguar intenciones.", "Stern gaze"),
      R(2, "Iniciativa astuta", "Suma también su mod. de Sab a la iniciativa.", "Cunning initiative"),
      R(2, "Detectar alineamiento", "A voluntad, detectar el caos, el mal, el bien o la ley (uno a la vez).", "Detect alignment"),
      R(2, "Rastrear", "+½ nivel a Supervivencia para seguir rastros.", "Track"),
      R(3, "Tácticas en solitario", "Sus aliados cuentan como si tuvieran sus dotes de trabajo en equipo, para lo que le beneficie a él.", "Solo tactics"),
      R(3, "Dote de trabajo en equipo", "Una dote de trabajo en equipo; otra cada 3 niveles. Puede cambiar la última que ganó (acción estándar, tantas veces al día como su mod. de Sab).", "Teamwork feat"),
      ...serie(desde(6, 3, 18), (n) => R(n, "Dote de trabajo en equipo", "Otra dote de trabajo en equipo.")),
      R(5, "Perdición", "Acción rápida: su arma gana la propiedad perdición (+2 y +2d6 de daño) contra un tipo de criatura. Tantos asaltos al día como su nivel.", "Bane"),
      R(5, "Discernir mentiras", "Como el conjuro, tantos asaltos al día como su nivel; activarlo es acción inmediata.", "Discern lies"),
      R(8, "Segundo juicio", "Cada uso de juicio le da dos juicios a la vez.", "Second judgment"),
      R(11, "Firme", "Si supera una salvación de Fortaleza o Voluntad que reduce el efecto, lo evita del todo (con armadura ligera o intermedia, o sin ella).", "Stalwart"),
      R(12, "Perdición mayor", "El daño extra de perdición sube a 4d6.", "Greater bane"),
      R(14, "Explotar la debilidad", "Sus críticos ignoran la reducción de daño y frenan un turno la regeneración; +1 por dado contra quien es vulnerable a una energía.", "Exploit weakness"),
      R(16, "Tercer juicio", "Cada uso de juicio le da tres juicios a la vez.", "Third judgment"),
      R(17, "Ejecutor", "Elige un juicio: cuando lo usa, cuenta como si tuviera 5 niveles más.", "Slayer"),
      R(20, "Juicio verdadero", "Gastando un uso de juicio, un ataque contra un enemigo: si acierta, Fort (CD 10 + ½ nivel + Sab) o muere. Ese enemigo queda inmune 24 horas, y no puede repetirlo en 1d4 asaltos.", "True judgment"),
    ],
    magia: { lista: "in", atributo: "sab", porDia: SEIS, conocidos: SEIS_CONOCIDOS },
  },
  {
    clave: "invocador", nombre: "Invocador", ingles: "Summoner", libro: "Guía del jugador avanzada", dg: 8, rangos: 2, ataque: "medio", buenas: ["vol"],
    rol: "Lanzador arcano unido a un eidolon, un ajeno que crece y cambia de forma con él.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas y armadura ligera (con ella lanza sus conjuros sin fallo arcano).",
    habilidades: ["artesania", "volar", "trato-animales", ...CONOCIMIENTOS, "linguistica", "profesion", "montar", "conocimiento-conjuros", "usar-objeto-magico"],
    rasgos: [
      R(1, "Eidolon", "Un ajeno que invoca con un ritual de 1 minuto y le acompaña hasta que lo despide o cae (a −Con PG). Crece con él (ver su tabla) y se moldea con puntos de evolución (garras, alas, mordisco…). Gana evasión (nivel 2), devoción (6), ataque múltiple (9), evasión mejorada (14) y +1 a una característica a los niveles 5, 10 y 15.", "Eidolon"),
      R(1, "Vínculo vital", "Puede perder PG para que su eidolon no caiga. Lejos de él (más de 100 pies), el eidolon se debilita.", "Life link"),
      R(1, "Trucos", "Conjuros de nivel 0 que puede lanzar a voluntad.", "Cantrips"),
      R(1, "Convocar monstruo I", "3 + mod. de Car veces al día, como aptitud sortílega (acción de asalto completo); dura 1 minuto por nivel. Solo mientras su eidolon no esté. Sube un nivel cada 2 niveles.", "Summon monster"),
      ...serie(desde(3, 2, 17), (n, i) => R(n, `Convocar monstruo ${["II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][i]}`, `Su convocar monstruo pasa a ser de nivel ${["II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][i]}.`)),
      R(19, "Portal", "Puede usar su convocar monstruo como portal (con su componente material) o como convocar monstruo IX.", "Gate"),
      R(2, "Sentidos vinculados", "Acción estándar: comparte los sentidos de su eidolon, tantos asaltos al día como su nivel.", "Bond senses"),
      R(4, "Aliado escudo", "Al alcance de su eidolon, +2 de escudo a la CA y +2 a las salvaciones.", "Shield ally"),
      R(6, "Llamada del creador", "Acción estándar: trae a su eidolon a su lado, como con puerta dimensional. 1/día, uno más cada 4 niveles.", "Maker's call"),
      R(8, "Transposición", "Con la llamada del creador, puede cambiar su sitio por el de su eidolon.", "Transposition"),
      R(10, "Aspecto", "Toma para sí hasta 2 puntos de evolución de su eidolon.", "Aspect"),
      R(12, "Aliado escudo mayor", "Los aliados al alcance del eidolon ganan +2 a la CA y a las salvaciones; él, +4.", "Greater shield ally"),
      R(14, "Vínculo de vida", "Mientras a su eidolon le queden PG, el daño que le mataría pasa al eidolon.", "Life bond"),
      R(16, "Fundir formas", "Acción de asalto completo: se funde con su eidolon, tantos asaltos al día como su nivel; dentro está a salvo y puede lanzar conjuros.", "Merge forms"),
      R(18, "Aspecto mayor", "Toma para sí hasta 6 puntos de evolución de su eidolon.", "Greater aspect"),
      R(20, "Eidolon gemelo", "Acción estándar: toma la forma de su eidolon, tantos minutos al día como su nivel.", "Twin eidolon"),
    ],
    magia: { lista: "su", atributo: "car", porDia: SEIS, conocidos: SEIS_CONOCIDOS },
    tabla: {
      titulo: "Eidolon",
      nota: "Salv.: las dos buenas / la mala (según su forma). Arm.: armadura natural. Evol.: puntos de evolución. Ataq.: ataques naturales como mucho.",
      columnas: [
        { titulo: "DG", valores: [1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 9, 10, 11, 12, 12, 13, 14, 15, 15].map(String) },
        { titulo: "AB", valores: [1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 9, 10, 11, 12, 12, 13, 14, 15, 15].map((x) => `+${x}`) },
        { titulo: "Salv.", valores: [2, 3, 3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 8, 8, 8, 9, 9, 9].map((b, i) => `+${b}/+${[0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5][i]}`) },
        { titulo: "Arm.", valores: [0, 2, 2, 2, 4, 4, 6, 6, 6, 8, 8, 10, 10, 10, 12, 12, 14, 14, 14, 16].map((x) => `+${x}`) },
        { titulo: "Fue/Des", valores: [0, 1, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 5, 6, 6, 7, 7, 7, 8].map((x) => `+${x}`) },
        { titulo: "Evol.", valores: [3, 4, 5, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 25, 26].map(String) },
        { titulo: "Ataq.", valores: [3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 7, 7].map(String) },
      ],
    },
  },
  {
    clave: "oraculo", nombre: "Oráculo", ingles: "Oracle", libro: "Guía del jugador avanzada", dg: 8, rangos: 4, ataque: "medio", buenas: ["vol"],
    rol: "Elegido por los dioses sin pedirlo: lanza magia divina por intuición, a cambio de cargar con una maldición.",
    alineamiento: "Cualquiera.",
    competencias: "Armas sencillas; armaduras ligeras e intermedias y escudos (salvo paveses).",
    habilidades: ["artesania", "diplomacia", "sanar", ...con("historia", "planos", "religion"), "profesion", "averiguar-intenciones", "conocimiento-conjuros"],
    rasgos: [
      R(1, "Misterio", "Elige un misterio (batalla, huesos, llama, sabiduría, cielo, olas, piedra, vida, viento…): da habilidades de clase, un conjuro conocido más en cada nivel par y la lista de sus revelaciones.", "Mystery"),
      R(1, "Maldición de oráculo", "Carga con una maldición (nublado, cojo, embrujado, lengua…) que le estorba, pero le da ventajas que crecen a los niveles 5, 10 y 15.", "Oracle's curse"),
      R(1, "Oraciones", "Conjuros de nivel 0 que puede lanzar a voluntad.", "Orisons"),
      R(1, "Curar o infligir", "Elige: conoce todos los conjuros de curar, o todos los de infligir, según puede lanzarlos (no cuentan para los conocidos)."),
      R(1, "Revelación", "Elige una revelación de su misterio. Otra a los niveles 3, 7, 11, 15 y 19.", "Revelation"),
      ...serie([3, 7, 11, 15, 19], (n) => R(n, "Revelación", "Otra revelación de su misterio.")),
      ...serie(desde(2, 2, 18), (n, i) => R(n, "Conjuro de misterio", `Aprende el conjuro de nivel ${i + 1} de su misterio (no cuenta para los conocidos).`, i === 0 ? "Mystery spell" : undefined)),
      R(20, "Revelación final", "El último poder de su misterio, el más fuerte.", "Final revelation"),
    ],
    magia: { lista: "cl", atributo: "car", porDia: ESPONTANEO, conocidos: ESPONTANEO_CONOCIDOS, extra: "Usa la lista de conjuros del clérigo." },
  },
];

// Por nivel (en el mismo nivel, en el orden escrito): así los apunta el asistente y así salen en Reglas.
for (const c of CLASES) c.rasgos.sort((a, b) => (a.nivel ?? 1) - (b.nivel ?? 1));

export function claseDe(texto: unknown): Clase | undefined {
  if (typeof texto !== "string") return undefined;
  const t = texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  if (!t) return undefined;
  return CLASES.find((c) => t.startsWith(c.clave.slice(0, -1)) || t === c.ingles.toLowerCase());
}

export const ataqueBase = (c: Clase, nivel: number) =>
  c.ataque === "alto" ? nivel : c.ataque === "medio" ? Math.floor((nivel * 3) / 4) : Math.floor(nivel / 2);

export const salvacionBase = (c: Clase, s: Salvacion, nivel: number) =>
  c.buenas.includes(s) ? 2 + Math.floor(nivel / 2) : Math.floor(nivel / 3);

/** Conjuros adicionales por atributo alto (tabla de la p. 17 del Manual básico). */
export const adicionales = (mod: number, nivelConjuro: number) =>
  nivelConjuro === 0 || mod < nivelConjuro ? 0 : Math.floor((mod - nivelConjuro) / 4) + 1;

