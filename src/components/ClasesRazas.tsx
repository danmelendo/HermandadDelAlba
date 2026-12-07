import { Fragment, useEffect } from "react";
import { CLASES, ataqueBase, ataques, salvacionBase, signo, type Clase } from "../lib/reglas/clases";
import { RAZAS, type Raza } from "../lib/reglas/razas";
import { HABILIDADES, type Atributo } from "../lib/ficha";

/* Clases y razas en Reglas (cuatro categorías más del índice): las clases del Manual básico, las
   avanzadas (pistolero y Guía del jugador avanzada), las híbridas (Guía de clases avanzada) y las razas, sacadas
   de src/lib/reglas/, las mismas que usa el asistente del despacho. Cada una en
   su página (/reglas/clase-barbaro, /reglas/raza-enano), con la tabla de nivel
   1 a 20 (ataque base, salvaciones y rasgos de cada nivel) y los conjuros al día. */

const NIVELES = Array.from({ length: 20 }, (_, i) => i + 1);
const ATRIBUTO: Record<Atributo, string> = { fue: "Fuerza", des: "Destreza", con: "Constitución", int: "Inteligencia", sab: "Sabiduría", car: "Carisma" };
const SALVACION = { fort: "Fortaleza", ref: "Reflejos", vol: "Voluntad" } as const;
const ATAQUE = { alto: "alto (igual al nivel)", medio: "medio (¾ del nivel)", bajo: "bajo (½ nivel)" } as const;

/** Las notas del asistente («ya sumado», «súmalo en Otros») sobran fuera de la ficha. */
const limpio = (t: string) => t.replace(/\s*\((?:ya sumad|súmalo)[^)]*\)/g, "");

/** Lo que se busca en cada una: nombre y todo lo que dice. */
const textoClase = (c: Clase) => [c.nombre, c.ingles, c.rol, ...c.rasgos.flatMap((r) => [r.nombre, r.ingles ?? "", r.texto])].join(" ");
const textoRaza = (r: Raza) => [r.nombre, r.ingles, r.rol, r.idiomas, ...r.rasgos.flatMap((x) => [x.nombre, x.texto])].join(" ");

export const esClaseORaza = (id?: string) => !!id && /^(clase|raza)-/.test(id);

const corto = (a: Atributo) => ATRIBUTO[a].slice(0, 3);
const ATAQUE_CORTO = { alto: "ataque alto", medio: "ataque medio", bajo: "ataque bajo" } as const;
const metaClase = (c: Clase) => `d${c.dg} · ${ATAQUE_CORTO[c.ataque]} · ${c.buenas.map((s) => SALVACION[s].slice(0, s === "fort" ? 4 : 3)).join(", ")}`;
const modsRaza = (r: Raza) => (r.libre ? "+2 a elegir" : Object.entries(r.mods).map(([k, v]) => `${signo(v!)} ${corto(k as Atributo)}`).join(", "));
const metaRaza = (r: Raza) => `${modsRaza(r)} · ${r.velocidad} pies`;

/** Lo que sale en la tarjeta de cada una, y el texto en el que se busca. */
type Tarjeta = { id: string; nombre: string; rol: string; meta: string; texto: string };
const deClase = (c: Clase): Tarjeta => ({ id: `clase-${c.clave}`, nombre: c.nombre, rol: c.rol, meta: metaClase(c), texto: textoClase(c) });
const deRaza = (r: Raza): Tarjeta => ({ id: `raza-${r.clave}`, nombre: r.nombre, rol: r.rol, meta: metaRaza(r), texto: textoRaza(r) });

const alfabetico = (cs: Clase[]) => [...cs].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

/** Cuatro categorías más del índice: las clases del Manual básico, las de otros libros, las híbridas y las razas. */
const CAMPOS: { id: string; nombre: string; corto: string; icono: string; tarjetas: Tarjeta[] }[] = [
  { id: "cat-pf-clases", nombre: "Clases", corto: "Clases", icono: "🛡", tarjetas: CLASES.filter((c) => !c.libro).map(deClase) },
  { id: "cat-pf-avanzadas", nombre: "Clases avanzadas", corto: "Avanzadas", icono: "⚜", tarjetas: alfabetico(CLASES.filter((c) => c.libro && !c.padres)).map(deClase) },
  { id: "cat-pf-hibridas", nombre: "Clases híbridas", corto: "Híbridas", icono: "🗡", tarjetas: alfabetico(CLASES.filter((c) => c.padres)).map(deClase) },
  { id: "cat-pf-razas", nombre: "Razas", corto: "Razas", icono: "🧝", tarjetas: RAZAS.map(deRaza) },
];
/** La categoría (su id) de una página de clase o de raza: «clase-mago» → «cat-pf-clases». */
export const campoClaseRaza = (id: string) => CAMPOS.find((c) => c.tarjetas.some((t) => t.id === id))?.id;
const iconoClase = (c: Clase) => (c.padres ? "🗡" : c.libro ? "⚜" : "🛡");

/** Las categorías con lo que casa con lo buscado (todo si no se busca nada), sin las que se quedan vacías. */
export function camposClasesRazas(casa?: (texto: string) => boolean) {
  return CAMPOS.map((c) => {
    const tarjetas = casa ? c.tarjetas.filter((t) => casa(t.texto)) : c.tarjetas;
    return { ...c, tarjetas, n: tarjetas.length };
  }).filter((c) => c.n > 0);
}

/** En el índice de Reglas, como categorías más: una tarjeta por clase y otra por raza. solo: la de la pestaña elegida. */
export function IndiceClasesRazas({ casa, abrir, solo }: { casa?: (texto: string) => boolean; abrir: (id: string) => void; solo?: string }) {
  return (
    <>
      {camposClasesRazas(casa).filter((campo) => !solo || campo.id === solo).map((campo) => (
        <section key={campo.id} className="reglas-campo" id={campo.id}>
          <h2 className="reglas-campo-titulo"><span aria-hidden>{campo.icono}</span> {campo.nombre} <small>{campo.n}</small></h2>
          <div className="reglas-cartas">
            {campo.tarjetas.map((t) => (
              <button key={t.id} id={`regla-${t.id}`} type="button" className="pagina regla-carta" onClick={() => abrir(t.id)}>
                <span className="regla-carta-titulo">{t.nombre}</span>
                <span className="regla-carta-texto">{t.rol}</span>
                <span className="regla-carta-meta">{t.meta}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** Una clase o una raza en su página, con la vuelta al índice y la anterior y la siguiente de su categoría. */
export function PaginaClaseRaza({ id, abrir, volver }: { id: string; abrir: (id: string) => void; volver: () => void }) {
  const campo = CAMPOS.find((c) => c.tarjetas.some((t) => t.id === id));
  const clase = CLASES.find((c) => `clase-${c.clave}` === id);
  const raza = RAZAS.find((r) => `raza-${r.clave}` === id);
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  if (!campo || !(clase || raza)) return (
    <section className="pagina">
      <p className="nota">No está esa página.</p>
      <button type="button" className="boton chico" onClick={volver}>← Índice</button>
    </section>
  );
  const i = campo.tarjetas.findIndex((t) => t.id === id);
  const antes = campo.tarjetas[i - 1];
  const despues = campo.tarjetas[i + 1];
  return (
    <>
      <div className="fila regla-migas">
        <button type="button" className="boton chico claro" onClick={volver}>← Índice</button>
        <span className="regla-migas-campo">{campo.icono} {campo.nombre} · {i + 1} de {campo.tarjetas.length}</span>
      </div>
      {clase ? <FichaClase c={clase} /> : <FichaRaza r={raza!} />}
      <nav className="regla-vecinas">
        {antes ? (
          <button type="button" className="pagina regla-carta" onClick={() => abrir(antes.id)}>
            <span className="etiqueta">← Anterior</span>
            <span className="regla-carta-titulo">{antes.nombre}</span>
          </button>
        ) : <span />}
        {despues ? (
          <button type="button" className="pagina regla-carta siguiente" onClick={() => abrir(despues.id)}>
            <span className="etiqueta">Siguiente →</span>
            <span className="regla-carta-titulo">{despues.nombre}</span>
          </button>
        ) : <span />}
      </nav>
    </>
  );
}

const nombreHabilidad = (clave: string) => HABILIDADES.find((h) => h.clave === clave)?.nombre ?? clave;
const irANivel = (n: number) => document.getElementById(`nivel-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

function FichaClase({ c }: { c: Clase }) {
  const deNivel = (n: number) => c.rasgos.filter((r) => (r.nivel ?? 1) === n);
  // Varios rasgos con el mismo nombre en un nivel (no pasa, pero por si acaso): una vez en la tabla.
  const nombres = (n: number) => [...new Set(deNivel(n).map((r) => r.nombre))];
  const habilidades = c.habilidades.map(nombreHabilidad).sort((a, b) => a.localeCompare(b, "es"));
  const m = c.magia;
  return (
    <article className="pagina regla-abierta pf">
      <p className="regla-abierta-campo etiqueta">{iconoClase(c)} {c.padres ? "Clase híbrida" : "Clase"} · {c.libro ?? "Manual básico"}</p>
      <h2>{c.nombre} <span className="pf-ingles">{c.ingles}</span></h2>
      <p className="pf-rol">{c.rol}</p>
      <dl className="renglones pf-datos">
        {c.padres && <div><dt>Mezcla de</dt><dd>{c.padres}.</dd></div>}
        <div><dt>Dado de golpe</dt><dd>d{c.dg}</dd></div>
        <div><dt>Rangos</dt><dd>{c.rangos} + mod. de Int por nivel</dd></div>
        <div><dt>Ataque base</dt><dd>{ATAQUE[c.ataque]}</dd></div>
        <div><dt>Salvaciones</dt><dd>buenas: {c.buenas.map((s) => SALVACION[s]).join(", ")}</dd></div>
        <div><dt>Alineamiento</dt><dd>{c.alineamiento}</dd></div>
        <div><dt>Competencias</dt><dd>{c.competencias}</dd></div>
        {m && <div><dt>Conjuros</dt><dd>{descripcionMagia(c)}</dd></div>}
        <div><dt>Habilidades de clase</dt><dd>{habilidades.join(", ")}.</dd></div>
      </dl>

      <h3 className="pf-titulo">Progresión</h3>
      <div className="pf-tabla-caja">
        <table className="pf-tabla">
          <thead>
            <tr>
              <th scope="col">Nv.</th><th scope="col">Ataque base</th><th scope="col">Fort</th><th scope="col">Ref</th><th scope="col">Vol</th>
            </tr>
          </thead>
          <tbody>
            {NIVELES.map((n) => {
              const rasgos = nombres(n);
              const general = [n % 2 === 1 && "dote", n % 4 === 0 && "+1 a una característica"].filter(Boolean).join(" · ");
              return (
                <Fragment key={n}>
                  <tr className="pf-numeros">
                    <th scope="row">{n}</th>
                    <td>{ataques(ataqueBase(c, n))}</td>
                    <td>{signo(salvacionBase(c, "fort", n))}</td>
                    <td>{signo(salvacionBase(c, "ref", n))}</td>
                    <td>{signo(salvacionBase(c, "vol", n))}</td>
                  </tr>
                  <tr className="pf-especial">
                    <td colSpan={5}>
                      {rasgos.length > 0
                        ? <button type="button" className="pf-ir" onClick={() => irANivel(n)}>{rasgos.join(", ")}</button>
                        : <span className="pf-nada">—</span>}
                      {general && <span className="pf-general"> · {general}</span>}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="nota pf-nota">
        Además, en cada nivel: d{c.dg} + mod. de Con PG (el primero, al máximo) y {c.rangos} + mod. de Int rangos. La dote de los niveles impares
        y el +1 a una característica (4, 8, 12, 16 y 20) van por nivel de personaje, no de clase. Toca los rasgos de un nivel para leerlos.
      </p>

      {c.tabla && (
        <>
          <h3 className="pf-titulo">{c.tabla.titulo}</h3>
          <div className="pf-tabla-caja">
            <table className="pf-tabla pf-rayada">
              <thead><tr><th scope="col">Nv.</th>{c.tabla.columnas.map((col) => <th key={col.titulo} scope="col">{col.titulo}</th>)}</tr></thead>
              <tbody>
                {NIVELES.map((n) => (
                  <tr key={n}><th scope="row">{n}</th>{c.tabla!.columnas.map((col) => <td key={col.titulo}>{col.valores[n - 1]}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.tabla.nota && <p className="nota pf-nota">{c.tabla.nota}</p>}
        </>
      )}

      {m && <TablaConjuros titulo={`${m.titulo ?? "Conjuros"} al día`} filas={m.porDia} notas={[
        "Más los adicionales por tener alta la característica.",
        m.porDia.some((f) => f.includes(0)) ? "0: solo los adicionales por característica alta." : "",
        m.extra ?? "",
        m.conocidos?.some((f) => f[0] != null) ? "Los de nivel 0 se lanzan a voluntad." : "",
      ]} />}
      {m?.conocidos && <TablaConjuros titulo={m.preparados ? "Conjuros preparados" : "Conjuros conocidos"} filas={m.conocidos} />}

      <h3 className="pf-titulo">Rasgos de clase</h3>
      {NIVELES.filter((n) => deNivel(n).length).map((n) => (
        <section key={n} id={`nivel-${n}`} className="pf-nivel">
          <h4>Nivel {n}</h4>
          {deNivel(n).map((r, k) => (
            <p key={k} className="pf-rasgo">
              <b>{r.nombre}</b>{r.ingles && <span className="pf-ingles"> ({r.ingles})</span>}. {limpio(r.texto)}
            </p>
          ))}
        </section>
      ))}
      <p className="nota pf-fuente">Fuente: el Manual básico{c.libro ? ` y ${c.libro}` : ""} de Pathfinder 1e, resumido. El detalle de cada rasgo, en <a href={`https://www.d20pfsrd.com/classes/${c.padres ? "hybrid-classes" : c.libro ? "base-classes" : "core-classes"}/${c.ingles.toLowerCase()}/`} target="_blank" rel="noreferrer">d20pfsrd</a>.</p>
    </article>
  );
}

function descripcionMagia(c: Clase): string {
  const m = c.magia!;
  if (m.lista === "al") return "extractos, de Inteligencia: los prepara cada día y funcionan como pociones que solo le sirven a él.";
  const arcana = ["ar", "br", "su", "bj", "sa"].includes(m.lista);
  const primero = m.porDia.findIndex((f) => f.some((x) => x != null)) + 1;
  return [
    `${arcana ? "arcanos" : "divinos"}, de ${ATRIBUTO[m.atributo]}`,
    m.preparados ? "prepara unos pocos cada día y lanza el que quiera de ellos con los espacios del día"
      : m.conocidos ? "espontáneos: conoce unos pocos y lanza el que quiera" : "los prepara cada día",
    primero > 1 ? `desde el nivel ${primero}` : "",
  ].filter(Boolean).join("; ") + ".";
}

function TablaConjuros({ titulo, filas, notas = [] }: { titulo: string; filas: (number | null)[][]; notas?: string[] }) {
  const desde0 = filas.some((f) => f[0] != null);
  const hasta = Math.max(...filas.map((f) => f.length)) - 1;
  const niveles = Array.from({ length: hasta + 1 - (desde0 ? 0 : 1) }, (_, i) => i + (desde0 ? 0 : 1));
  const texto = notas.filter(Boolean).join(" ");
  return (
    <>
      <h3 className="pf-titulo">{titulo}</h3>
      <div className="pf-tabla-caja">
        <table className="pf-tabla pf-rayada">
          <thead>
            <tr><th scope="col">Nv.</th>{niveles.map((k) => <th key={k} scope="col">{k}</th>)}</tr>
          </thead>
          <tbody>
            {NIVELES.map((n) => (
              <tr key={n}>
                <th scope="row">{n}</th>
                {niveles.map((k) => <td key={k}>{filas[n - 1]?.[k] ?? "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="nota pf-nota">Columnas: nivel del conjuro.{texto && ` ${texto}`}</p>
    </>
  );
}

function FichaRaza({ r }: { r: Raza }) {
  const mods = Object.entries(r.mods).map(([k, v]) => `${signo(v!)} ${ATRIBUTO[k as Atributo]}`);
  return (
    <article className="pagina regla-abierta pf">
      <p className="regla-abierta-campo etiqueta">🧝 Raza · Manual básico</p>
      <h2>{r.nombre} <span className="pf-ingles">{r.ingles}</span></h2>
      <p className="pf-rol">{r.rol}</p>
      <dl className="renglones pf-datos">
        <div><dt>Características</dt><dd>{r.libre ? "+2 a una, a elegir" : mods.join(", ")}</dd></div>
        <div><dt>Tamaño</dt><dd>{r.tamano === "P" ? "Pequeño" : "Mediano"}</dd></div>
        <div><dt>Velocidad</dt><dd>{r.velocidad} pies{r.velocidadFija ? ", aunque lleve armadura o carga" : ""}</dd></div>
        <div><dt>Idiomas</dt><dd>{r.idiomas}</dd></div>
      </dl>
      <h3 className="pf-titulo">Rasgos raciales</h3>
      {r.rasgos.map((x, k) => (
        <p key={k} className="pf-rasgo"><b>{x.nombre}</b>. {limpio(x.texto)}</p>
      ))}
      <p className="nota pf-fuente">Fuente: el Manual básico de Pathfinder 1e, resumido. El detalle, en <a href={`https://www.d20pfsrd.com/races/core-races/${r.ingles.toLowerCase()}/`} target="_blank" rel="noreferrer">d20pfsrd</a>.</p>
    </article>
  );
}
