import type { Atributo } from "../ficha";
import type { Rasgo } from "./razas";

/* Las 11 clases del Manual básico de Pathfinder 1e y el pistolero (Combate
   definitivo), del nivel 1 al 20. Habilidades de clase con las claves de
   HABILIDADES. Las usan el asistente del despacho (escribe en la ficha los
   rasgos hasta el nivel del PJ) y el apartado «Clases y razas» de Reglas.
   «(ya sumado)» en un texto es una nota para quien lee la ficha: el asistente
   ya lo ha puesto en su sitio. Reglas lo quita. */

export type Salvacion = "fort" | "ref" | "vol";
export type ListaConjuros = "ar" | "br" | "cl" | "dr" | "pa" | "ex";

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
  /** Una tabla propia, aparte de la de progresión (la ráfaga del monje…): un valor por nivel en cada columna. */
  tabla?: { titulo: string; columnas: { titulo: string; valores: string[] }[] };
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
      porDia: [
        [null, 1], [null, 2], [null, 3], [null, 3, 1], [null, 4, 2], [null, 4, 3], [null, 4, 3, 1], [null, 4, 4, 2], [null, 5, 4, 3], [null, 5, 4, 3, 1],
        [null, 5, 4, 4, 2], [null, 5, 5, 4, 3], [null, 5, 5, 4, 3, 1], [null, 5, 5, 4, 4, 2], [null, 5, 5, 5, 4, 3],
        [null, 5, 5, 5, 4, 3, 1], [null, 5, 5, 5, 4, 4, 2], [null, 5, 5, 5, 5, 4, 3], [null, 5, 5, 5, 5, 5, 4], [null, 5, 5, 5, 5, 5, 5],
      ],
      conocidos: [
        [4, 2], [5, 3], [6, 4], [6, 4, 2], [6, 4, 3], [6, 4, 4], [6, 5, 4, 2], [6, 5, 4, 3], [6, 5, 4, 4], [6, 5, 5, 4, 2],
        [6, 6, 5, 4, 3], [6, 6, 5, 4, 4], [6, 6, 5, 5, 4, 2], [6, 6, 6, 5, 4, 3], [6, 6, 6, 5, 4, 4],
        [6, 6, 6, 5, 5, 4, 2], [6, 6, 6, 6, 5, 4, 3], [6, 6, 6, 6, 5, 4, 4], [6, 6, 6, 6, 5, 5, 4], [6, 6, 6, 6, 6, 5, 5],
      ],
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
      porDia: [
        [null, 3], [null, 4], [null, 5], [null, 6, 3], [null, 6, 4], [null, 6, 5, 3], [null, 6, 6, 4], [null, 6, 6, 5, 3], [null, 6, 6, 6, 4], [null, 6, 6, 6, 5, 3],
        [null, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 6, 4],
        [null, 6, 6, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 6, 6, 6, 5, 3], [null, 6, 6, 6, 6, 6, 6, 6, 6, 4], [null, 6, 6, 6, 6, 6, 6, 6, 6, 6],
      ],
      conocidos: [
        [4, 2], [5, 2], [5, 3], [6, 3, 1], [6, 4, 2], [7, 4, 2, 1], [7, 5, 3, 2], [8, 5, 3, 2, 1], [8, 5, 4, 3, 2], [9, 5, 4, 3, 2, 1],
        [9, 5, 5, 4, 3, 2], [9, 5, 5, 4, 3, 2, 1], [9, 5, 5, 4, 4, 3, 2], [9, 5, 5, 4, 4, 3, 2, 1], [9, 5, 5, 4, 4, 4, 3, 2],
        [9, 5, 5, 4, 4, 4, 3, 2, 1], [9, 5, 5, 4, 4, 4, 3, 3, 2], [9, 5, 5, 4, 4, 4, 3, 3, 2, 1], [9, 5, 5, 4, 4, 4, 3, 3, 3, 2], [9, 5, 5, 4, 4, 4, 3, 3, 3, 3],
      ],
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

