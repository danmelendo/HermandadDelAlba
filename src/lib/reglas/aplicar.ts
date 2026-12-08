import type { FichaDatos } from "../api";
import { conSigno, CORTO, esObjeto, HABILIDADES, modificador, type Atributo, type DatosHabilidad } from "../ficha";
import { adicionales, ataqueBase, CLASES, clasesDe, libroDeClase, salvacionBase, type Clase } from "./clases";
import { RAZAS, type Raza } from "./razas";

/* Asistente de ficha: escribe en la ficha lo que dan la raza y la clase.
   No es un motor de reglas: aplica una vez y todo queda editable a mano.
   Para poder repetirlo sin duplicar, apunta en `asistente` (clave oculta, no
   está en ESQUEMA) qué sumó a los atributos y qué habilidades marcó, y cada
   rasgo que añade lleva `origen`.
   Multiclase: cada clase con sus niveles, como en Foundry. Se suman el ataque base,
   las salvaciones base y los PG de cada una; los rasgos y la magia van por el nivel
   en esa clase, y la ficha dice «Pícaro 3 / Espadachín 1» con el nivel total. */

/** Una clase y los niveles que tiene en ella. */
export type NivelClase = { clase: string; nivel: number };

export type Eleccion = {
  raza: string;
  libre: Atributo;
  /** Sus clases con los niveles de cada una (multiclase, si hay más de una). La primera es la del
      nivel 1 del PJ: la que da el dado de golpe al máximo. Las que están sin elegir no cuentan. */
  clases: NivelClase[];
  /** Sumar los modificadores raciales a los atributos (no si ya estaban sumados a mano). */
  sumarRaza: boolean;
  /** Recalcular ataque base, salvaciones, iniciativa, BMC, DMC y CA de toque. */
  combate: boolean;
  /** Recalcular los PG máximos (máximo del dado a nivel 1, media después). */
  pg: boolean;
  /** Borrar también los rasgos escritos a mano en esas secciones. */
  sustituir: boolean;
};

type Registro = {
  raza?: { clave: string; sumados: Partial<Record<Atributo, number>> };
  /** clave: la primera clase (los registros de antes de la multiclase solo tienen esa); clases: todas, con su nivel. */
  clase?: { clave: string; habilidades: string[]; clases?: NivelClase[] };
};
type ItemLista = { nombre?: string; texto?: string; origen?: string; orden?: number; nivel?: number };

const ATRIBUTOS: Atributo[] = ["fue", "des", "con", "int", "sab", "car"];
const obj = (v: unknown): Record<string, unknown> => (esObjeto(v) ? { ...v } : {});
const num = (v: unknown) => (typeof v === "number" ? v : null);
const acotar = (n: number) => Math.max(1, Math.min(20, Math.floor(n) || 1));

type Tomada = { c: Clase; nivel: number };

/** Las clases elegidas que existen, sin repetir (si una sale dos veces, se suman sus niveles). */
function tomadas(lista: NivelClase[]): Tomada[] {
  const r: Tomada[] = [];
  for (const x of lista) {
    const c = CLASES.find((k) => k.clave === x.clase);
    if (!c) continue;
    const ya = r.find((t) => t.c === c);
    if (ya) ya.nivel = acotar(ya.nivel + x.nivel);
    else r.push({ c, nivel: acotar(x.nivel) });
  }
  return r;
}
const nivelEn = (ts: Tomada[], clave: string) => ts.find((t) => t.c.clave === clave)?.nivel ?? 0;

/** Movimiento rápido: +10 pies (el del monje, 10 más cada 3 niveles). Varios no se suman: el mayor. */
const rapidoDe = (ts: Tomada[]) =>
  Math.max(0, ...ts.map(({ c, nivel }) => (!c.rapido || nivel < c.rapido ? 0 : c.clave === "monje" ? 10 * Math.floor(nivel / 3) : 10)));

/** Bonificadores de clase a la CA que valen contra toque y en la DMC (sin armadura o con ligera): el del
    monje (Sab, y +1 cada 4 niveles), el de esquiva del luchador y Ágil (pistolero desde el 2 y espadachín
    desde el 3; si tiene los dos, cuenta el mayor). */
function caDeClases(ts: Tomada[], sab: number) {
  const n = (k: string) => nivelEn(ts, k);
  const monje = n("monje") ? Math.max(0, sab) + Math.floor(n("monje") / 4) : 0;
  const luchador = [4, 9, 13, 18].filter((x) => n("luchador") >= x).length;
  const agil = Math.max(n("pistolero") >= 2 ? Math.floor((n("pistolero") + 2) / 4) : 0, n("espadachin") >= 3 ? Math.floor((n("espadachin") + 1) / 4) : 0);
  return monje + luchador + agil;
}

export function modsDe(raza: Raza, libre: Atributo): Partial<Record<Atributo, number>> {
  return raza.libre ? { [libre]: 2 } : raza.mods;
}

/** Quita de una lista lo que puso el asistente (y, si se pide, todo) y añade lo nuevo. */
function rehacerLista(lista: unknown, origen: string, sustituir: boolean, nuevos: ItemLista[], prefijo: string) {
  const fuera = Object.entries(obj(lista)).filter(([, v]) => !sustituir && !(esObjeto(v) && (v as ItemLista).origen === origen));
  const quitados = Object.keys(obj(lista)).length - fuera.length;
  const dentro = nuevos.map((it, i) => [`${prefijo}-${i + 1}`, { ...it, origen, orden: it.orden ?? i + 1 }] as const);
  return { lista: Object.fromEntries([...dentro, ...fuera]), quitados };
}

export function aplicar(datos: FichaDatos, e: Eleccion): { datos: FichaDatos; cambios: string[] } {
  const d: FichaDatos = structuredClone(datos);
  const cambios: string[] = [];
  const reg: Registro = obj(d.asistente) as Registro;
  const raza = RAZAS.find((r) => r.clave === e.raza);
  const elegidas = tomadas(e.clases);
  // Sin clase elegida, para la velocidad y el combate valen las que apuntó el asistente la última vez.
  const previas = reg.clase?.clases ?? (reg.clase?.clave ? [{ clase: reg.clase.clave, nivel: num(d.nivel) ?? 1 }] : []);
  const ts = elegidas.length ? elegidas : tomadas(previas);
  const total = ts.reduce((s, t) => s + t.nivel, 0);
  const multi = ts.length > 1;
  const at = obj(d.atributos) as Record<string, number>;
  const hab = obj(d.habilidades) as Record<string, DatosHabilidad>;
  for (const k of Object.keys(hab)) hab[k] = { ...obj(hab[k]) };
  const mod = (a: Atributo) => modificador(at[a]) ?? 0;

  /* --------------------------------------------------------------- raza -- */
  if (raza) {
    d.raza = raza.nombre;
    const nuevos = modsDe(raza, e.libre);
    const antes = reg.raza?.sumados ?? {};
    if (e.sumarRaza) {
      const linea: string[] = [];
      for (const a of ATRIBUTOS) {
        const delta = (nuevos[a] ?? 0) - (antes[a] ?? 0);
        if (!delta) continue;
        const v = typeof at[a] === "number" ? at[a] : 10;
        at[a] = v + delta;
        linea.push(`${CORTO[a]} ${v} → ${at[a]}`);
      }
      if (linea.length) cambios.push(`Atributos: ${linea.join(", ")}.`);
      reg.raza = { clave: raza.clave, sumados: nuevos };
    } else {
      reg.raza = { clave: raza.clave, sumados: {} };
      const txt = ATRIBUTOS.filter((a) => nuevos[a]).map((a) => `${CORTO[a]} ${conSigno(nuevos[a]!)}`).join(", ");
      if (txt) cambios.push(`Modificadores raciales (${txt}) sin sumar: se dan por sumados.`);
    }

    const rasgos: ItemLista[] = [
      ...raza.rasgos.map((r) => ({ nombre: r.nombre, texto: r.texto })),
      { nombre: "Idiomas", texto: raza.idiomas },
    ];
    const r = rehacerLista(d.raciales, "raza", e.sustituir, rasgos, "raza");
    d.raciales = r.lista;
    cambios.push(`Rasgos raciales: ${rasgos.length}${r.quitados ? ` (sustituyen a ${r.quitados})` : ""}.`);

    for (const h of Object.values(hab)) delete h.raza;
    for (const [k, v] of Object.entries(raza.habilidades ?? {})) hab[k] = { ...obj(hab[k]), raza: v };
    if (raza.habilidades) {
      cambios.push(`Habilidades: ${Object.entries(raza.habilidades).map(([k, v]) => `${HABILIDADES.find((h) => h.clave === k)?.nombre} ${conSigno(v)}`).join(", ")}.`);
    }

    const vel = raza.velocidad + rapidoDe(ts);
    d.combate = { ...obj(d.combate), velocidad: `${vel} pies` };
    cambios.push(`Velocidad ${vel} pies.`);
  }

  /* ------------------------------------------------------------- clases -- */
  if (elegidas.length) {
    d.clase = multi ? elegidas.map((t) => `${t.c.nombre} ${t.nivel}`).join(" / ") : elegidas[0].c.nombre;
    d.nivel = total;
    if (multi) cambios.push(`Clase: ${d.clase}, nivel ${total} de personaje${total > 20 ? " (pasa de 20)" : ""}.`);

    // Por clase y nivel; en multiclase, con la clase delante («Espadachín 1. …»).
    const rasgos: ItemLista[] = elegidas
      .flatMap(({ c, nivel }) => c.rasgos.filter((r) => (r.nivel ?? 1) <= nivel)
        .map((r) => ({ nombre: r.nombre, texto: `${multi ? c.nombre : "Nivel"} ${r.nivel ?? 1}. ${r.texto}`, nivel: r.nivel })))
      .map((r, i) => ({ ...r, orden: i + 1 }));
    const r = rehacerLista(d.rasgos, "clase", e.sustituir, rasgos, "clase");
    d.rasgos = r.lista;
    const hasta = elegidas.map((t) => (multi ? `${t.c.nombre} ${t.nivel}` : `hasta nivel ${t.nivel}`)).join(", ");
    cambios.push(`Rasgos de clase (${hasta}): ${rasgos.length}${r.quitados ? ` (sustituyen a ${r.quitados})` : ""}.`);

    // Habilidades de clase (las de todas): desmarca las que marcó el asistente antes y marca las nuevas.
    const deClase = [...new Set(elegidas.flatMap((t) => t.c.habilidades))];
    for (const k of reg.clase?.habilidades ?? []) if (hab[k] && !deClase.includes(k)) delete hab[k].clase;
    for (const k of deClase) hab[k] = { ...obj(hab[k]), clase: true };
    reg.clase = { clave: elegidas[0].c.clave, habilidades: deClase, clases: elegidas.map((t) => ({ clase: t.c.clave, nivel: t.nivel })) };
    const humano = raza?.clave === "humano";
    const rangos = multi
      ? `${elegidas.map((t) => `${t.c.rangos} + Int por nivel de ${t.c.nombre}`).join(", ")}${humano ? ", y +1 por nivel (humano)" : ""}`
      : `${elegidas[0].c.rangos} + Int${humano ? " + 1 (humano)" : ""}`;
    cambios.push(`Habilidades de clase: ${deClase.length} marcadas. Rangos por nivel: ${rangos}.`);

    // Bonificadores de clase a habilidades (conocimiento de bardo, sentido de la naturaleza).
    for (const h of Object.values(hab)) delete h.rasgo;
    const rasgo: Record<string, number> = {};
    const bardo = nivelEn(elegidas, "bardo");
    if (bardo) for (const h of HABILIDADES) if (h.clave.startsWith("conocimiento-") && h.clave !== "conocimiento-conjuros") rasgo[h.clave] = Math.max(1, Math.floor(bardo / 2));
    if (nivelEn(elegidas, "druida")) Object.assign(rasgo, { "conocimiento-naturaleza": 2, supervivencia: 2 });
    for (const [k, v] of Object.entries(rasgo)) hab[k] = { ...obj(hab[k]), rasgo: v };

    // Magia: conjuros al día (con los adicionales por atributo) en la sección de Magia, uno por cada
    // clase que lance con su nivel en ella. El primero conserva la clave de siempre (y lo revelado).
    const conj = obj(d.conjuros);
    for (const [k, v] of Object.entries(conj)) if (esObjeto(v) && (v as ItemLista).origen === "clase") delete conj[k];
    let puestos = 0;
    // Y los libros de conjuros (magia.libros), para preparar y lanzar en la app. Los que puso el
    // asistente se rehacen; los demás (de Foundry, o puestos a mano) se quedan.
    const magia = obj(d.magia);
    const libros = obj(magia.libros);
    for (const [k, v] of Object.entries(libros)) if (esObjeto(v) && v.origen === "asistente") delete libros[k];
    const LIBROS = ["primary", "secondary", "tertiary"].filter((k) => !(k in libros));
    for (const { c, nivel } of elegidas) {
      const m = c.magia;
      const fila = m?.porDia[nivel - 1] ?? [];
      if (!m || !fila.some((x) => x !== null && x !== undefined)) continue;
      const am = mod(m.atributo);
      const libro = libroDeClase(c, nivel, am);
      const k = LIBROS.shift();
      if (libro && k) libros[k] = { ...libro, origen: "asistente" };
      const porDia = fila.map((n, i) => (n === null || n === undefined ? null : `${i}: ${n + adicionales(am, i)}${i > 0 && adicionales(am, i) ? ` (${n}+${adicionales(am, i)})` : ""}`)).filter(Boolean);
      const conocidos = m.conocidos?.[nivel - 1]?.map((n, i) => (n === null || n === undefined ? null : `${i}: ${n}`)).filter(Boolean);
      const texto = [
        `Por día — ${porDia.join(" · ")}.`,
        conocidos?.length ? `${m.preparados ? "Preparados" : "Conocidos"} — ${conocidos.join(" · ")}.` : "",
        m.extra ?? "",
        `CD = 10 + nivel del conjuro ${am < 0 ? "−" : "+"} ${Math.abs(am)} (${CORTO[m.atributo]}).`,
      ].filter(Boolean).join(" ");
      const titulo = multi ? `Conjuros al día (${c.nombre})` : "Conjuros al día";
      conj[puestos ? `clase-por-dia-${c.clave}` : "clase-por-dia"] = { nombre: titulo, texto, origen: "clase", orden: puestos - 10 };
      cambios.push(`Magia${multi ? ` de ${c.nombre}` : ""}: ${texto}`);
      puestos++;
    }
    d.conjuros = conj;
    if (Object.keys(libros).length || "magia" in d) d.magia = { ...magia, libros };
  }

  d.atributos = at;
  d.habilidades = hab;

  /* ------------------------------------------------ combate y salvaciones -- */
  const rz = raza ?? RAZAS.find((x) => x.clave === reg.raza?.clave);
  if (ts.length && e.combate) {
    const tam = rz?.tamano === "P" ? 1 : 0;
    const suma = (f: (t: Tomada) => number) => ts.reduce((s, t) => s + f(t), 0);
    const bab = suma((t) => ataqueBase(t.c, t.nivel));
    const caClase = caDeClases(ts, mod("sab"));
    // Entrenamiento en maniobras del monje: su nivel de monje en vez de su parte del ataque base.
    const monje = ts.find((t) => t.c.clave === "monje");
    const baseBmc = monje && monje.nivel >= 3 ? bab - ataqueBase(monje.c, monje.nivel) + monje.nivel : bab;
    const gracia = nivelEn(ts, "paladin") >= 2 ? Math.max(0, mod("car")) : 0;
    const extra = (rz?.salvaciones ?? 0) + gracia;
    const sal = {
      fort: suma((t) => salvacionBase(t.c, "fort", t.nivel)) + mod("con") + extra,
      ref: suma((t) => salvacionBase(t.c, "ref", t.nivel)) + mod("des") + extra,
      vol: suma((t) => salvacionBase(t.c, "vol", t.nivel)) + mod("sab") + extra,
    };
    const co = {
      ...obj(d.combate),
      bab,
      ini: mod("des"),
      bmc: baseBmc + mod("fue") - tam,
      dmc: 10 + baseBmc + mod("fue") + mod("des") - tam + caClase,
      toque: 10 + mod("des") + tam + caClase,
    };
    d.combate = co;
    d.salvaciones = { ...obj(d.salvaciones), ...sal };
    cambios.push(`Ataque base ${conSigno(bab)} · Fort ${conSigno(sal.fort)}, Ref ${conSigno(sal.ref)}, Vol ${conSigno(sal.vol)} · Inic. ${conSigno(co.ini)} · BMC ${conSigno(co.bmc)} · DMC ${co.dmc} · Toque ${co.toque}. La CA y la CA desprevenido dependen de la armadura: no se tocan.`);
    if (multi) {
      const base = (t: Tomada) => `${t.c.nombre} ${t.nivel}: ataque ${conSigno(ataqueBase(t.c, t.nivel))}, Fort ${conSigno(salvacionBase(t.c, "fort", t.nivel))}, Ref ${conSigno(salvacionBase(t.c, "ref", t.nivel))}, Vol ${conSigno(salvacionBase(t.c, "vol", t.nivel))}`;
      cambios.push(`Multiclase: se suman el ataque base y las salvaciones base de cada clase (${ts.map(base).join("; ")}).`);
    }
  }
  if (ts.length && e.pg) {
    const pg = obj(d.pg);
    const viejo = num(pg.max);
    // El nivel 1 del PJ, al máximo del dado de su primera clase; los demás, la media de su dado (d8: 5).
    const media = (c: Clase) => c.dg / 2 + 1;
    const [primera, ...resto] = ts;
    const max = primera.c.dg + (primera.nivel - 1) * media(primera.c) + resto.reduce((s, t) => s + t.nivel * media(t.c), 0) + mod("con") * total;
    const actual = num(pg.actual);
    d.pg = { ...pg, max, actual: actual === null || actual === viejo || actual > max ? max : actual };
    const como = multi
      ? `d${primera.c.dg} de ${primera.c.nombre} al máximo en el nivel 1; después, ${ts.map((t) => `${media(t.c)} por nivel de ${t.c.nombre}`).join(" y ")}`
      : `d${primera.c.dg} ${total === 1 ? "al máximo" : `al máximo y ${media(primera.c)} por nivel después`}`;
    cambios.push(`PG máximos: ${viejo ?? "—"} → ${max} (${como}, + Con). Sin el PG de clase predilecta.`);
  }

  d.asistente = reg;
  return { datos: d, cambios };
}

/** Raza y clases que ya tiene la ficha: lo escrito (también la multiclase de Foundry) y, si no se
    entiende, lo que apuntó el asistente. */
export function eleccionInicial(datos: FichaDatos, razaDe: (t: unknown) => Raza | undefined): Eleccion {
  const reg = obj(datos.asistente) as Registro;
  const raza = RAZAS.find((r) => r.clave === reg.raza?.clave) ?? razaDe(datos.raza);
  const nivel = num(datos.nivel) ?? 1;
  const escritas = clasesDe(datos.clase, nivel).flatMap((x) => (x.clase ? [{ clase: x.clase.clave, nivel: x.nivel }] : []));
  const apuntadas = reg.clase?.clases ?? (reg.clase?.clave ? [{ clase: reg.clase.clave, nivel }] : []);
  const at = obj(datos.atributos);
  const todo10 = ATRIBUTOS.every((a) => at[a] === undefined || at[a] === 10);
  const sumados = reg.raza?.sumados ?? {};
  const libre = (ATRIBUTOS.find((a) => sumados[a]) ?? "fue") as Atributo;
  return {
    raza: raza?.clave ?? "",
    libre,
    clases: escritas.length ? escritas : apuntadas.length ? apuntadas : [{ clase: "", nivel }],
    // Si ya hay atributos puestos a mano y el asistente no sumó nada, lo normal es que ya estén sumados.
    sumarRaza: todo10 || Object.keys(sumados).length > 0,
    combate: true,
    pg: true,
    sustituir: false,
  };
}
