import { createContext, lazy, Suspense, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { miPetate, misCofres, misEspacios, miTiempoLibre, type Cofre, type ItemPetate } from "../lib/api";
import { categoria, misCodex } from "../lib/codex";
import { haceCuanto, monedas, oro } from "../lib/formato";
import { nubeConfigurada } from "../lib/supabase";
import { DetalleObjeto, tieneDetalle } from "../components/ObjetoPropio";

/* El equipo del jugador: la bolsa (en monedas) y los objetos. Lo que va dentro
   de otro (la mochila y lo que lleva) se despliega debajo de su contenedor, y
   un objeto de la casa (con descripción o bonos del máster), con lo suyo.
   Debajo, sus habitaciones de la sede («HDA · Espacios»: las ve como en
   Foundry y, si puede, las decora) y sus cofres (los almacenes de Foundry),
   solo para mirar. */

// Solo se descarga si tiene alguna habitación.
const Habitaciones = lazy(() => import("../components/Habitacion"));

/** PO, PP y PC de un total en po. */
function Bolsa({ total, etiqueta }: { total: number; etiqueta: string }) {
  const m = monedas(total);
  return (
    <div className="bolsa" aria-label={etiqueta}>
      <span className="moneda oro"><b>{m.po.toLocaleString("es-ES")}</b><span>PO</span></span>
      <span className="moneda plata"><b>{m.pp}</b><span>PP</span></span>
      <span className="moneda cobre"><b>{m.pc}</b><span>PC</span></span>
    </div>
  );
}

/** Un cofre: su dinero y lo que guarda (con lo que va dentro de cada contenedor). */
function CofreVista({ c }: { c: Cofre }) {
  const ids = new Set(c.objetos.map((o) => o.id));
  const comoItem = (o: Cofre["objetos"][number], i: number): ItemPetate => ({ id: i, item: o.item, cantidad: o.cantidad, notas: o.notas === "equipado" ? null : o.notas, dentro_de: null }) // en un cofre nada va «equipado»;
  const indice = new Map(c.objetos.map((o, i) => [o.id, i]));
  const items = c.objetos.map((o, i) => ({ ...comoItem(o, i), dentro_de: o.dentro && ids.has(o.dentro) ? indice.get(o.dentro)! : null }));
  const sueltos = items.filter((i) => i.dentro_de === null);
  const hijos = (id: number) => items.filter((i) => i.dentro_de === id);
  return (
    <section className="pagina cofre">
      <h2>🗝️ {c.espacio ?? c.nombre}</h2>
      <p className="tenue cofre-sub">
        {c.espacio ? `Cofre «${c.nombre}»` : "Cofre"}
        {c.compartido && " · compartido"} · visto en Foundry {haceCuanto(c.visto_at)}
      </p>
      <Bolsa total={c.oro} etiqueta={`Monedas del cofre ${c.nombre}`} />
      {items.length === 0 ? (
        <p className="hueco">No guarda objetos.</p>
      ) : (
        <ul className="entradas">
          {sueltos.map((it) => <Objeto key={it.id} it={it} hijos={hijos} />)}
        </ul>
      )}
    </section>
  );
}

/** nivel: tope por si alguien mete A en B y B en A (no debería pasar: el despacho no lo deja). */
/** Qué objetos del petate son documentos del Codex: id del objeto → id del documento. */
const DocumentosDelPetate = createContext<{ jugadorId: string; docs: Map<number, string> } | null>(null);

function Objeto({ it, hijos, nivel = 0 }: { it: ItemPetate; hijos: (id: number) => ItemPetate[]; nivel?: number }) {
  const dentro = nivel < 4 ? hijos(it.id) : [];
  const codex = useContext(DocumentosDelPetate);
  const doc = codex?.docs.get(it.id);
  // Un objeto de la casa (con descripción o bonos del máster) se despliega como un contenedor.
  const detalle = tieneDetalle(it);
  const linea = (
    <>
      <span className="entrada-nombre">{it.item}</span>
      {it.cantidad > 1 && <span className="cifra tenue-inline"> ×{it.cantidad}</span>}
      {it.notas && <span className="nota-objeto"> · {it.notas}</span>}
      {detalle && <span className="objeto-marca" title="Tiene descripción o bonos">✦</span>}
      {doc && codex && <Link to="/j/$jugadorId/codex/$docId" params={{ jugadorId: codex.jugadorId, docId: doc }} className="objeto-leer">📖 Leer</Link>}
    </>
  );
  if (!dentro.length && !detalle) return <li>{linea}</li>;
  return (
    <li className="contenedor">
      <details>
        <summary>
          {linea}
          {dentro.length > 0 && <span className="contenedor-cuenta">{dentro.length} {dentro.length === 1 ? "cosa" : "cosas"}</span>}
        </summary>
        <DetalleObjeto it={it} />
        {dentro.length > 0 && (
          <ul className="entradas contenido">
            {dentro.map((h) => <Objeto key={h.id} it={h} hijos={hijos} nivel={nivel + 1} />)}
          </ul>
        )}
      </details>
    </li>
  );
}

export function Petate() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId" });
  const petate = useQuery({
    queryKey: ["petate", jugadorId],
    queryFn: () => miPetate(jugadorId),
    enabled: nubeConfigurada,
    refetchInterval: 60_000,
  });
  const cofres = useQuery({ queryKey: ["cofres", jugadorId], queryFn: () => misCofres(jugadorId), enabled: nubeConfigurada, refetchInterval: 60_000 });
  const espacios = useQuery({ queryKey: ["espacios", jugadorId], queryFn: () => misEspacios(jugadorId), enabled: nubeConfigurada, refetchInterval: 120_000 });
  // Los documentos del Codex que puede leer (la misma consulta que la sección «Documentos»).
  const docs = useQuery({ queryKey: ["codex", jugadorId], queryFn: () => misCodex(jugadorId), enabled: nubeConfigurada, refetchInterval: 120_000 });

  if (!petate.data) return <p className="tenue-claro">{petate.error?.message ?? "Cargando…"}</p>;
  const { items } = petate.data;
  const ids = new Set(items.map((i) => i.id));
  // Suelto = sin contenedor, o con uno que no llega (por si acaso).
  const sueltos = items.filter((i) => i.dentro_de === null || !ids.has(i.dentro_de));
  const hijos = (id: number) => items.filter((i) => i.dentro_de === id);
  const lista = cofres.data ?? [];
  const deObjetos = new Map((docs.data ?? []).flatMap((d) => (d.inventario ?? []).map((i): [number, string] => [i, d.id])));
  const enCofres = lista.reduce((t, c) => t + Number(c.oro), 0);

  return (
    <>
    <section className="pagina">
      <h2>Equipo</h2>
      <Bolsa total={Number(petate.data.oro)} etiqueta="Bolsa" />
      {lista.length > 0 && (
        <p className="tenue total-cofres">
          En {lista.length === 1 ? "tu cofre" : "tus cofres"}: {oro(enCofres)} · en total: <b>{oro(Number(petate.data.oro) + enCofres)}</b>
        </p>
      )}
      {items.length === 0 ? (
        <p className="hueco">No llevas nada más encima.</p>
      ) : (
        <DocumentosDelPetate.Provider value={{ jugadorId, docs: deObjetos }}>
          <ul className="entradas">
            {sueltos.map((it) => <Objeto key={it.id} it={it} hijos={hijos} />)}
          </ul>
        </DocumentosDelPetate.Provider>
      )}
    </section>
    <Documentos jugadorId={jugadorId} />
    <ProyectosEnMarcha jugadorId={jugadorId} />
    {!!espacios.data?.length && (
      <Suspense fallback={<p className="tenue-claro">Cargando la habitación…</p>}>
        <Habitaciones espacios={espacios.data} jugadorId={jugadorId} />
      </Suspense>
    )}
    {lista.map((c) => <CofreVista key={c.id} c={c} />)}
    </>
  );
}

/** Lo que está fabricando (proyectos del tiempo libre), con enlace a su página. */
function ProyectosEnMarcha({ jugadorId }: { jugadorId: string }) {
  const t = useQuery({ queryKey: ["tiempo-libre", jugadorId], queryFn: () => miTiempoLibre(jugadorId), enabled: nubeConfigurada, refetchInterval: 120_000 });
  const enCurso = (t.data?.proyectos ?? []).filter((p) => p.estado === "en_curso");
  if (!enCurso.length) return null;
  return (
    <section className="pagina">
      <h2>⚒ Fabricando</h2>
      <ul className="entradas">
        {enCurso.map((p) => {
          const total = p.tipo === "mundano" ? p.precio * 10 : p.precio;
          return <li key={p.id}>{p.nombre}{p.cantidad > 1 ? ` ×${p.cantidad}` : ""} <span className="tenue-inline">· {Math.floor((p.avance / total) * 100)} %</span></li>;
        })}
      </ul>
      <Link to="/j/$jugadorId/tiempo" params={{ jugadorId }} className="boton chico secundario">🕯️ Tiempo libre y proyectos</Link>
    </section>
  );
}

/** Los documentos del Codex HDA que puede leer: los de su petate, los que le marca el máster y aquellos en los que tiene permiso en Foundry. */
function Documentos({ jugadorId }: { jugadorId: string }) {
  const docs = useQuery({ queryKey: ["codex", jugadorId], queryFn: () => misCodex(jugadorId), enabled: nubeConfigurada, refetchInterval: 120_000 });
  if (!docs.data?.length) return null;
  return (
    <section className="pagina">
      <h2>Documentos</h2>
      <ul className="documentos">
        {docs.data.map((d) => (
          <li key={d.id}>
            <Link to="/j/$jugadorId/codex/$docId" params={{ jugadorId, docId: d.id }} className="documento">
              {d.portada || d.escena ? <img src={d.portada ?? d.escena!} alt="" loading="lazy" /> : <span className="documento-sin">✦</span>}
              <span className="documento-texto">
                <b>{d.titulo}</b>
                <span className="tenue-inline">{categoria(d.categoria).uno}{d.paginas > 1 ? ` · ${d.paginas} páginas` : ""}{d.objeto ? ` · en tu petate` : ""}</span>
                {d.resumen && <span className="documento-resumen">{d.resumen}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
