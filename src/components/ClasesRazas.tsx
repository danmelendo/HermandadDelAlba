import { Fragment, useEffect } from "react";
import { CLASES, ataqueBase, ataques, salvacionBase, signo, type Clase } from "../lib/reglas/clases";
import { RAZAS, type Raza } from "../lib/reglas/razas";
import { HABILIDADES, type Atributo } from "../lib/ficha";

/* Clases y razas en Reglas (dos categorías más del índice): las del Manual básico (y el pistolero), sacadas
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

/** Las clases y razas que casan con lo buscado (todas si no se busca nada). */
export function filtrarClasesRazas(casa?: (texto: string) => boolean) {
  return {
    clases: casa ? CLASES.filter((c) => casa(textoClase(c))) : CLASES,
    razas: casa ? RAZAS.filter((r) => casa(textoRaza(r))) : RAZAS,
  };
}

const corto = (a: Atributo) => ATRIBUTO[a].slice(0, 3);
const ATAQUE_CORTO = { alto: "ataque alto", medio: "ataque medio", bajo: "ataque bajo" } as const;
const metaClase = (c: Clase) => `d${c.dg} · ${ATAQUE_CORTO[c.ataque]} · ${c.buenas.map((s) => SALVACION[s].slice(0, s === "fort" ? 4 : 3)).join(", ")}`;
const modsRaza = (r: Raza) => (r.libre ? "+2 a elegir" : Object.entries(r.mods).map(([k, v]) => `${signo(v!)} ${corto(k as Atributo)}`).join(", "));
const metaRaza = (r: Raza) => `${modsRaza(r)} · ${r.velocidad} pies`;

/** Las dos categorías del índice, con lo que casa con lo buscado: para los saltos de arriba. */
export function camposClasesRazas(casa?: (texto: string) => boolean) {
  const { clases, razas } = filtrarClasesRazas(casa);
  return [
    { id: "cat-pf-clases", nombre: "Clases", icono: "🛡", n: clases.length },
    { id: "cat-pf-razas", nombre: "Razas", icono: "🧝", n: razas.length },
  ].filter((c) => c.n > 0);
}

/** En el índice de Reglas, como dos categorías más: una tarjeta por clase y otra por raza. */
export function IndiceClasesRazas({ casa, abrir }: { casa?: (texto: string) => boolean; abrir: (id: string) => void }) {
  const { clases, razas } = filtrarClasesRazas(casa);
  const tarjeta = (id: string, titulo: string, texto: string, meta: string) => (
    <button key={id} id={`regla-${id}`} type="button" className="pagina regla-carta" onClick={() => abrir(id)}>
      <span className="regla-carta-titulo">{titulo}</span>
      <span className="regla-carta-texto">{texto}</span>
      <span className="regla-carta-meta">{meta}</span>
    </button>
  );
  return (
    <>
      {clases.length > 0 && (
        <section className="reglas-campo" id="cat-pf-clases">
          <h2 className="reglas-campo-titulo"><span aria-hidden>🛡</span> Clases <small>{clases.length}</small></h2>
          <div className="reglas-cartas">
            {clases.map((c) => tarjeta(`clase-${c.clave}`, c.nombre, c.rol, metaClase(c)))}
          </div>
        </section>
      )}
      {razas.length > 0 && (
        <section className="reglas-campo" id="cat-pf-razas">
          <h2 className="reglas-campo-titulo"><span aria-hidden>🧝</span> Razas <small>{razas.length}</small></h2>
          <div className="reglas-cartas">
            {razas.map((r) => tarjeta(`raza-${r.clave}`, r.nombre, r.rol, metaRaza(r)))}
          </div>
        </section>
      )}
    </>
  );
}

/** Una clase o una raza en su página, con la vuelta al índice y la anterior y la siguiente. */
export function PaginaClaseRaza({ id, abrir, volver }: { id: string; abrir: (id: string) => void; volver: () => void }) {
  const [, tipo, clave] = /^(clase|raza)-(.*)$/.exec(id) ?? [];
  const esClase = tipo === "clase";
  const lista: { clave: string; nombre: string }[] = esClase ? CLASES : RAZAS;
  const i = lista.findIndex((x) => x.clave === clave);
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  if (i < 0) return (
    <section className="pagina">
      <p className="nota">No está esa {esClase ? "clase" : "raza"}.</p>
      <button type="button" className="boton chico" onClick={volver}>← Índice</button>
    </section>
  );
  const pre = esClase ? "clase-" : "raza-";
  const antes = lista[i - 1];
  const despues = lista[i + 1];
  return (
    <>
      <div className="fila regla-migas">
        <button type="button" className="boton chico claro" onClick={volver}>← Índice</button>
        <span className="regla-migas-campo">{esClase ? "🛡 Clases" : "🧝 Razas"} · {i + 1} de {lista.length}</span>
      </div>
      {esClase ? <FichaClase c={CLASES[i]} /> : <FichaRaza r={RAZAS[i]} />}
      <nav className="regla-vecinas">
        {antes ? (
          <button type="button" className="pagina regla-carta" onClick={() => abrir(pre + antes.clave)}>
            <span className="etiqueta">← Anterior</span>
            <span className="regla-carta-titulo">{antes.nombre}</span>
          </button>
        ) : <span />}
        {despues ? (
          <button type="button" className="pagina regla-carta siguiente" onClick={() => abrir(pre + despues.clave)}>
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
      <p className="regla-abierta-campo etiqueta">🛡 Clase · {c.libro ?? "Manual básico"}</p>
      <h2>{c.nombre} <span className="pf-ingles">{c.ingles}</span></h2>
      <p className="pf-rol">{c.rol}</p>
      <dl className="renglones pf-datos">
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
        </>
      )}

      {m && <TablaConjuros titulo="Conjuros al día" filas={m.porDia} notas={[
        "Más los adicionales por tener alta la característica.",
        m.porDia.some((f) => f.includes(0)) ? "0: solo los adicionales por característica alta." : "",
        m.extra ?? "",
        m.porDia.every((f) => f[0] == null) ? "Los de nivel 0 se lanzan a voluntad." : "",
      ]} />}
      {m?.conocidos && <TablaConjuros titulo="Conjuros conocidos" filas={m.conocidos} />}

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
      <p className="nota pf-fuente">Fuente: el Manual básico{c.libro ? ` y ${c.libro}` : ""} de Pathfinder 1e, resumido. El detalle de cada rasgo, en <a href={`https://www.d20pfsrd.com/classes/${c.libro ? "base-classes" : "core-classes"}/${c.ingles.toLowerCase()}/`} target="_blank" rel="noreferrer">d20pfsrd</a>.</p>
    </article>
  );
}

function descripcionMagia(c: Clase): string {
  const m = c.magia!;
  const arcana = m.lista === "ar" || m.lista === "br";
  const primero = m.porDia.findIndex((f) => f.some((x) => x != null)) + 1;
  return [
    `${arcana ? "arcanos" : "divinos"}, de ${ATRIBUTO[m.atributo]}`,
    m.conocidos ? "espontáneos: conoce unos pocos y lanza el que quiera" : "los prepara cada día",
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
