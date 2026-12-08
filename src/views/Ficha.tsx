import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { fichaRevelada, type FichaDatos, imagenFichaJugador } from "../lib/api";
import { Retrato } from "../components/Retrato";
import { TextoConImagenes } from "../components/Trasfondo";
import { ImportarFoundry } from "../components/ImportarFoundry";
import { ExportarFoundry } from "../components/ExportarFoundry";
import { OrdenesPermanentes } from "../components/Ordenes";
import { copiasDe, defHabilidad, ESQUEMA, esObjeto, HABILIDADES, modificador, mostrar, conSigno, ordenados, type DatosHabilidad } from "../lib/ficha";
import { nubeConfigurada } from "../lib/supabase";

/* La ficha es del jugador: la trae de Foundry (o la rellena el máster) y la ve
   entera (get_ficha_revelada la devuelve completa en campañas asíncronas).
   Lo que falta se pinta como hueco. */

const Olvido = () => <span className="olvido" title="Sin apuntar">?</span>;

function Seccion({ titulo, vacia, children }: { titulo: string; vacia: boolean; children: ReactNode }) {
  return (
    <section className={`pagina ${vacia ? "olvidada" : ""}`}>
      <h2>{titulo}</h2>
      {children}
    </section>
  );
}

// Los colores de Health Estimate; cualquier otra cosa se ignora.
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i;

/* Con «PF1 PG ocultos» en Foundry, get_ficha_revelada no trae los PG actuales
   (pg.oculto): como allí, la estimación de Health Estimate y el máximo. */
function PgOcultos({ pg, max }: { pg: Record<string, unknown>; max: number }) {
  const est: Record<string, unknown> = esObjeto(pg.estimacion) ? pg.estimacion : {};
  const texto = typeof est.texto === "string" && est.texto.trim() ? est.texto.trim() : null;
  const color = typeof est.color === "string" && COLOR.test(est.color.trim()) ? est.color.trim() : null;
  return (
    <>
      <p className="pg pg-oculto" title="Tus PG los lleva el máster: ves cómo estás, no la cifra">
        {color && <span className="pg-punto" style={{ background: color }} aria-hidden="true" />}
        <span className="pg-estimacion">{texto ?? "?"}</span>
      </p>
      <p className="pg-max-solo">Máximo {max}</p>
    </>
  );
}

function Pg({ f }: { f: FichaDatos }) {
  const pg = esObjeto(f.pg) ? f.pg : {};
  const max = typeof pg.max === "number" ? pg.max : 0;
  if (pg.oculto === true) return <PgOcultos pg={pg} max={max} />;
  const act = typeof pg.actual === "number" ? pg.actual : max;
  return (
    <>
      <p className="pg">
        <span className="pg-actual">{act}</span>
        <span className="pg-max">/ {max}</span>
      </p>
      <span className="barra vida">
        <span style={{ width: `${max ? Math.max(0, Math.min(100, (act / max) * 100)) : 0}%` }} />
      </span>
    </>
  );
}

type Grupo = Extract<(typeof ESQUEMA)[number], { tipo: "grupo" }>;

function Casillas({ s, f }: { s: Grupo; f: FichaDatos }) {
  const g = esObjeto(f[s.clave]) ? (f[s.clave] as Record<string, unknown>) : null;
  return (
    <div className={`casillas ${s.mod ? "atributos" : ""}`}>
      {s.campos.map((c) => {
        const v = g?.[c.clave];
        const m = s.mod ? modificador(v) : null;
        return (
          <div key={c.clave} className={`casilla ${v === undefined ? "vacia" : ""}`} title={c.etiqueta}>
            <span className="casilla-nombre">{c.corta ?? c.etiqueta}</span>
            <span className="casilla-valor">{v === undefined ? <Olvido /> : mostrar(v, c.signo)}</span>
            {s.mod && <span className="casilla-mod">{m === null ? "" : conSigno(m)}</span>}
          </div>
        );
      })}
    </div>
  );
}

const ATRIBUTOS = ESQUEMA.find((s): s is Grupo => s.tipo === "grupo" && s.clave === "atributos")!;

/* Arriba, como en la hoja de Foundry: el retrato a la izquierda (con los PG
   debajo) y las características a la derecha. */
function Cabeza({ f, jugadorId }: { f: FichaDatos; jugadorId: string }) {
  return (
    <section className="pagina ficha-cabeza">
      <div className="ficha-cabeza-izq">
        <Retrato jugadorId={jugadorId} editable lamina />
        <div className="ficha-cabeza-pg">
          <span className="etiqueta">Puntos de golpe</span>
          <Pg f={f} />
        </div>
      </div>
      <div className="ficha-cabeza-der">
        <h2>{ATRIBUTOS.titulo}</h2>
        <Casillas s={ATRIBUTOS} f={f} />
      </div>
    </section>
  );
}

/* La descripción de un rasgo, dote o conjuro, legible: un párrafo por línea y
   las etiquetas de las reglas («Beneficio:», «Normal:», «Especial:»…) en negrita. */
const ETIQUETA = /^([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü/() ]{1,30}):\s+/;
function Descripcion({ texto }: { texto: string }) {
  const parrafos = texto.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return (
    <div className="entrada-texto">
      {parrafos.map((l, i) => {
        const m = ETIQUETA.exec(l);
        return (
          <p key={i}>
            {m ? <><b>{m[1]}:</b> {l.slice(m[0].length)}</> : l}
          </p>
        );
      })}
    </div>
  );
}

function Cuerpo({ f, fuera = [], jugadorId }: { f: FichaDatos; fuera?: string[]; jugadorId?: string }) {
  return (
    <>
      {ESQUEMA.filter((s) => !("clave" in s) || !fuera.includes(s.clave)).map((s) => {
        if (s.tipo === "identidad") {
          const alguna = s.campos.some((c) => f[c.clave] !== undefined);
          return (
            <Seccion key="identidad" titulo={s.titulo} vacia={!alguna}>
              <dl className="renglones">
                {s.campos.map((c) => (
                  <div key={c.clave}>
                    <dt>{c.etiqueta}</dt>
                    <dd>{f[c.clave] === undefined ? <Olvido /> : mostrar(f[c.clave])}</dd>
                  </div>
                ))}
              </dl>
            </Seccion>
          );
        }

        if (s.tipo === "pg") {
          return (
            <Seccion key="pg" titulo={s.titulo} vacia={false}>
              <Pg f={f} />
            </Seccion>
          );
        }

        if (s.tipo === "grupo") {
          return (
            <Seccion key={s.clave} titulo={s.titulo} vacia={!esObjeto(f[s.clave])}>
              <Casillas s={s} f={f} />
            </Seccion>
          );
        }

        if (s.tipo === "habilidades") {
          /* Llegan solo las reveladas (con su total ya calculado). Si hay alguna,
             se pinta el catálogo entero y las demás quedan con "?". */
          const hab = esObjeto(f.habilidades) ? f.habilidades : {};
          const filas = [
            ...HABILIDADES.flatMap((def) => [
              { k: def.clave, nombre: def.nombre },
              ...(def.abierta ? copiasDe(def.clave, hab).map((k) => ({ k, nombre: def.nombre })) : []),
            ]),
            // Las propias, creadas a mano en Foundry («Ligar»), al final y por orden alfabético.
            ...Object.entries(hab)
              .filter(([k, v]) => esObjeto(v) && !defHabilidad(k, v as DatosHabilidad) && typeof (v as DatosHabilidad).nombre === "string")
              .map(([k, v]) => ({ k, nombre: (v as DatosHabilidad).nombre! }))
              .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
          ];
          const alguna = filas.some(({ k }) => esObjeto(hab[k]));
          return (
            <Seccion key={s.clave} titulo={s.titulo} vacia={!alguna}>
              {!alguna ? (
                <p className="hueco">Nada apuntado.</p>
              ) : (
                <ul className="habilidades">
                  {filas.map(({ k, nombre }) => {
                    const h = esObjeto(hab[k]) ? (hab[k] as DatosHabilidad) : null;
                    return (
                      <li key={k} className={h ? (h.clase ? "de-clase" : "") : "vacia"}>
                        <span className="hab-nombre">
                          {nombre}
                          {h?.detalle && <span className="tenue-inline"> ({h.detalle})</span>}
                          {h?.clase && <span className="hab-at" title="Habilidad de clase">clase</span>}
                        </span>
                        <span className="cifra">
                          {!h ? <Olvido /> : typeof h.total === "number" ? conSigno(h.total) : <span className="tenue-inline" title="Sin entrenar">—</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Seccion>
          );
        }

        if (s.tipo === "lista") {
          const items = ordenados(f[s.clave]).map(([, it]) => it);
          return (
            <Seccion key={s.clave} titulo={s.titulo} vacia={items.length === 0}>
              {items.length === 0 ? (
                <p className="hueco">Nada apuntado.</p>
              ) : (
                <ul className="entradas">
                  {items.map((it, i) => (
                    <li key={i}>
                      {/* Solo el nombre; la descripción, al tocarlo (si no, la ficha sería enorme). */}
                      {it.texto ? (
                        <details className="entrada">
                          <summary>
                            <span className="entrada-nombre">{it.nombre || "—"}</span>
                            {typeof it.total === "number" && <span className="cifra"> {conSigno(it.total)}</span>}
                          </summary>
                          <Descripcion texto={it.texto} />
                        </details>
                      ) : (
                        <>
                          <span className="entrada-nombre">{it.nombre || "—"}</span>
                          {typeof it.total === "number" && <span className="cifra"> {conSigno(it.total)}</span>}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>
          );
        }

        const t = f[s.clave];
        return (
          <Seccion key={s.clave} titulo={s.titulo} vacia={typeof t !== "string" || !t}>
            {/* Con el formato de Discord (negrita, cursiva, títulos, listas…), como en la crónica, y sus imágenes. */}
            {typeof t === "string" && t
              ? <TextoConImagenes texto={t} capitular cargar={(id) => (jugadorId ? imagenFichaJugador(jugadorId, id) : Promise.resolve(null))} />
              : <p className="hueco">Nada apuntado.</p>}
          </Seccion>
        );
      })}
    </>
  );
}

/* Sin ficha todavía: que la traiga de Foundry (o que espere a que el máster
   la rellene). */
function Espera({ jugadorId }: { jugadorId: string }) {
  return (
    <>
      <section className="pagina espera">
        <Retrato jugadorId={jugadorId} editable grande />
        <p className="espera-frase">Aún no hay ficha.</p>
        <p className="tenue">Tráela de Foundry aquí debajo, o espera a que el máster la registre. Toca el círculo para subir un retrato de tu personaje.</p>
      </section>
      <ImportarFoundry jugadorId={jugadorId} abierto />
    </>
  );
}

export function Ficha() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId" });
  // Misma consulta (y caché) que la cabecera.
  const ficha = useQuery({
    queryKey: ["ficha", jugadorId],
    queryFn: () => fichaRevelada(jugadorId),
    enabled: nubeConfigurada,
    refetchInterval: 60_000,
  });

  if (!nubeConfigurada) return <Cuerpo f={{}} />;
  if (ficha.error) return <p className="error-claro">{ficha.error.message}</p>;
  if (!ficha.isSuccess) return <p className="tenue-claro">Cargando…</p>;
  return ficha.data ? (
    <>
      <Cabeza f={ficha.data} jugadorId={jugadorId} />
      <Cuerpo f={ficha.data} fuera={["pg", "atributos"]} jugadorId={jugadorId} />
      <OrdenesPermanentes jugadorId={jugadorId} />
      <ImportarFoundry jugadorId={jugadorId} />
      <ExportarFoundry jugadorId={jugadorId} f={ficha.data} />
    </>
  ) : (
    <Espera jugadorId={jugadorId} />
  );
}
