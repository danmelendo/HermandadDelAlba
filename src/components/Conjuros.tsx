import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { catalogoConjuro, catalogoConjuros, descansarConjuros, lanzarConjuro, prepararConjuros, type FichaDatos } from "../lib/api";
import { esObjeto, ordenados, type Item } from "../lib/ficha";
import { Descripcion } from "./Descripcion";

/* Conjuros del día, en la ficha del jugador (si tiene magia.libros): por libro
   y por nivel, lo preparado con un círculo por cada vez (lleno: por lanzar;
   tocarlo lo lanza; vacío: lanzado, tocarlo lo deshace). Los espontáneos gastan
   espacios de su nivel. «Preparar» elige de la lista de su clase (el catálogo,
   si conoce la lista entera: clérigo, druida, sacerdote de guerra…) o de su
   libro (mago, bruja…). «Descansar» lo deja todo por lanzar. El servidor valida
   todo (preparar_conjuros, lanzar_conjuro, descansar_conjuros); si la ficha va
   con Foundry, el módulo lo aplica allí. */

type Libro = {
  clase?: string; nombre?: string; tipo?: string; modo?: string; lista?: boolean;
  espacios?: Record<string, unknown>; gastados?: Record<string, unknown>;
};
type Entrada = [string, Item];

const NIVELES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const MODOS: Record<string, string> = {
  prepared: "Prepara sus conjuros cada día",
  spontaneous: "Lanza sin preparar: gasta espacios de cada nivel",
  hybrid: "Prepara sus conjuros y los lanza con espacios de cada nivel",
};
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : 0);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function librosDe(f: FichaDatos): Record<string, Libro> {
  const m = esObjeto(f.magia) ? f.magia : {};
  return esObjeto(m.libros) ? (m.libros as Record<string, Libro>) : {};
}
export const hayLibros = (f: FichaDatos) => Object.keys(librosDe(f)).length > 0;

/** El libro de un conjuro: el suyo o, si no lo dice, el único que haya (como conjuros_libro en el servidor). */
const libroDe = (it: Item, unico: string | undefined) => it.libro ?? unico;

function Nombre({ it, veces }: { it: Item; veces?: number }) {
  const nombre = (
    <>
      <span className="entrada-nombre">{it.nombre || "—"}</span>
      {!!veces && veces > 1 && <span className="tenue-inline"> ×{veces}</span>}
    </>
  );
  return it.texto ? (
    <details className="entrada">
      <summary>{nombre}</summary>
      <Descripcion texto={it.texto} />
    </details>
  ) : (
    <span className="conjuro-nombre">{nombre}</span>
  );
}

function Bolas({ nombre, total, lanzados, ocupado, lanzar }: {
  nombre: string; total: number; lanzados: number; ocupado: boolean; lanzar: (deshacer: boolean) => void;
}) {
  return (
    <span className="bolas">
      {Array.from({ length: total }, (_, i) => {
        const hecho = i >= total - lanzados;
        return (
          <button
            key={i}
            type="button"
            className={`bola ${hecho ? "lanzada" : ""}`}
            disabled={ocupado}
            aria-label={hecho ? `Deshacer: ${nombre} sin lanzar` : `Lanzar ${nombre}`}
            title={hecho ? "Lanzado (tócalo para deshacer)" : "Por lanzar (tócalo al lanzarlo)"}
            onClick={() => lanzar(hecho)}
          />
        );
      })}
    </span>
  );
}

function LibroDia({ k, lib, items, unico, ocupado, lanzar, preparar }: {
  k: string; lib: Libro; items: Entrada[]; unico: string | undefined; ocupado: boolean;
  lanzar: (clave: string, deshacer: boolean) => void; preparar: () => void;
}) {
  const modo = lib.modo ?? "prepared";
  const preparan = modo !== "spontaneous";
  const esp = lib.espacios ?? {};
  const delLibro = items.filter(([, it]) => libroDe(it, unico) === k);
  const enUso = (it: Item) => !preparan || n(it.preparado) > 0;
  const niveles = NIVELES.filter((nv) => n(esp[nv]) > 0 || delLibro.some(([, it]) => n(it.nivel) === nv && enUso(it)));
  const sinPreparar = preparan ? delLibro.filter(([, it]) => n(it.preparado) === 0) : [];

  return (
    <div className="libro-conjuros">
      <div className="fila">
        <h3>{lib.nombre || "Conjuros"}</h3>
        {preparan && <button type="button" className="boton chico secundario" onClick={preparar}>Preparar</button>}
      </div>
      <p className="nota">{MODOS[modo] ?? modo}.</p>
      {niveles.length === 0 && <p className="hueco">Sin conjuros por día apuntados: que el máster los ponga.</p>}
      {niveles.map((nv) => {
        const deNivel = delLibro.filter(([, it]) => n(it.nivel) === nv && enUso(it));
        const total = n(esp[nv]);
        const preparados = deNivel.reduce((t, [, it]) => t + n(it.preparado), 0);
        const lanzados = modo === "prepared" ? deNivel.reduce((t, [, it]) => t + Math.min(n(it.lanzados), n(it.preparado)), 0) : n(lib.gastados?.[nv]);
        const cuenta = nv === 0
          ? "a voluntad"
          : modo === "prepared"
            ? `${preparados - lanzados} por lanzar${preparados < total ? ` · ${total - preparados} sin preparar` : ""}`
            : `${Math.max(0, total - lanzados)} de ${total} espacios`;
        return (
          <div key={nv} className="nivel-conjuros">
            <h4>Nivel {nv} <span className="tenue-inline">· {cuenta}</span></h4>
            {modo !== "prepared" && nv > 0 && total > 0 && (
              <div className="fila espacios-nivel">
                <span className="bolas solo-ver" aria-label={`${Math.max(0, total - lanzados)} de ${total} espacios`}>
                  {Array.from({ length: total }, (_, i) => <span key={i} className={`bola ${i >= total - lanzados ? "lanzada" : ""}`} />)}
                </span>
                {lanzados > 0 && deNivel[0] && (
                  <button type="button" className="boton chico secundario" disabled={ocupado} onClick={() => lanzar(deNivel[0][0], true)}>Deshacer uno</button>
                )}
              </div>
            )}
            {deNivel.length === 0 ? (
              <p className="hueco">{preparan ? "Nada preparado." : "Ninguno conocido de este nivel."}</p>
            ) : (
              <ul className="entradas">
                {deNivel.map(([clave, it]) => (
                  <li key={clave} className="conjuro-dia">
                    <Nombre it={it} veces={modo === "prepared" && nv > 0 ? 0 : n(it.preparado)} />
                    {nv > 0 && modo === "prepared" && (
                      <Bolas nombre={it.nombre ?? ""} total={n(it.preparado)} lanzados={Math.min(n(it.lanzados), n(it.preparado))} ocupado={ocupado} lanzar={(d) => lanzar(clave, d)} />
                    )}
                    {nv > 0 && modo !== "prepared" && (
                      <button type="button" className="boton chico" disabled={ocupado || lanzados >= total} onClick={() => lanzar(clave, false)}>Lanzar</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {sinPreparar.length > 0 && (
        <details className="plegable-simple">
          <summary>Sin preparar ({sinPreparar.length})</summary>
          <ul className="entradas">
            {sinPreparar.map(([clave, it]) => (
              <li key={clave}><Nombre it={it} /> <span className="tenue-inline">· nivel {n(it.nivel)}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- preparar -- */

type Opcion = { id: string; clave?: string; uuid?: string; nombre: string; nivel: number; escuela?: string | null; ingles?: string | null; texto?: string };
type Eleccion = Opcion & { veces: number };

function DetalleCatalogo({ uuid }: { uuid: string }) {
  const q = useQuery({ queryKey: ["conjuro-catalogo", uuid], queryFn: () => catalogoConjuro(uuid), staleTime: Infinity });
  if (q.isPending) return <p className="tenue">Abriendo…</p>;
  if (q.error) return <p className="error">{q.error.message}</p>;
  const c = q.data;
  if (!c) return <p className="tenue">No está en el catálogo.</p>;
  const DATOS: [string, string][] = [["componentes", "Componentes"], ["tiempo", "Tiempo"], ["alcance", "Alcance"], ["objetivo", "Objetivo"], ["area", "Área"], ["duracion", "Duración"], ["salvacion", "Salvación"], ["rc", "RC"]];
  const lineas = DATOS.filter(([k]) => c.datos?.[k]).map(([k, et]) => `${et}: ${c.datos[k]}`);
  return <Descripcion texto={[c.escuela ? `Escuela: ${c.escuela}` : "", ...lineas, c.texto].filter(Boolean).join("\n")} />;
}

function OpcionConjuro({ o, poner, lleno }: { o: Opcion; poner: () => void; lleno: boolean }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <li className="opcion">
      <details className="entrada" onToggle={(e) => setAbierta((e.target as HTMLDetailsElement).open)}>
        <summary>
          <span className="entrada-nombre">{o.nombre}</span>
          {o.escuela && <span className="tenue-inline"> · {o.escuela}</span>}
        </summary>
        {abierta && (o.texto ? <Descripcion texto={o.texto} /> : o.uuid ? <DetalleCatalogo uuid={o.uuid} /> : null)}
      </details>
      <button type="button" className="boton chico" disabled={lleno} onClick={poner} aria-label={`Preparar ${o.nombre}`}>+</button>
    </li>
  );
}

function Preparar({ k, lib, items, unico, jugadorId, cerrar }: {
  k: string; lib: Libro; items: Entrada[]; unico: string | undefined; jugadorId: string; cerrar: () => void;
}) {
  const qc = useQueryClient();
  const esp = lib.espacios ?? {};
  const niveles = NIVELES.filter((nv) => n(esp[nv]) > 0);
  const hasta = niveles.length ? Math.max(...niveles) : 0;
  const delLibro = items.filter(([, it]) => libroDe(it, unico) === k);
  const [elegidos, setElegidos] = useState<Eleccion[]>(() => delLibro
    .filter(([, it]) => n(it.preparado) > 0)
    .map(([clave, it]) => ({ id: clave, clave, uuid: it.uuid, nombre: it.nombre || "—", nivel: n(it.nivel), texto: it.texto, veces: n(it.preparado) })));
  const [buscando, setBuscando] = useState<number | null>(null);
  const [busca, setBusca] = useState("");

  // Conoce toda la lista de su clase: elige del catálogo; si no (mago, bruja…), de su libro.
  const catalogo = useQuery({
    queryKey: ["catalogo-conjuros", lib.clase, hasta],
    queryFn: () => catalogoConjuros(lib.clase!, hasta),
    enabled: !!lib.lista && !!lib.clase,
    staleTime: 60 * 60_000,
  });
  const yaEnFicha = new Set(delLibro.map(([, it]) => it.uuid).filter(Boolean));
  const opciones: Opcion[] = [
    ...delLibro.map(([clave, it]) => ({ id: clave, clave, uuid: it.uuid, nombre: it.nombre || "—", nivel: n(it.nivel), texto: it.texto })),
    ...(catalogo.data ?? []).filter((c) => !yaEnFicha.has(c.uuid)).map((c) => ({ id: c.uuid, uuid: c.uuid, nombre: c.nombre, nivel: c.nivel, escuela: c.escuela, ingles: c.ingles })),
  ];

  const usados = (nv: number) => elegidos.filter((e) => e.nivel === nv).reduce((t, e) => t + e.veces, 0);
  const cambiar = (id: string, d: number) => setElegidos((es) => es.map((e) => (e.id === id ? { ...e, veces: e.veces + d } : e)).filter((e) => e.veces > 0));
  const poner = (o: Opcion) => setElegidos((es) => (es.some((e) => e.id === o.id) ? es.map((e) => (e.id === o.id ? { ...e, veces: e.veces + 1 } : e)) : [...es, { ...o, veces: 1 }]));

  const guardar = useMutation({
    mutationFn: () => prepararConjuros(jugadorId, k, elegidos.map((e) => (e.clave ? { clave: e.clave, veces: e.veces } : { uuid: e.uuid!, veces: e.veces }))),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["ficha", jugadorId] });
      cerrar();
    },
  });

  return (
    <div className="libro-conjuros preparando">
      <h3>Preparar · {lib.nombre || "Conjuros"}</h3>
      <p className="nota">
        {lib.lista ? "Elige de la lista de tu clase." : "Elige de los conjuros de tu libro."} Lo ya lanzado hoy sigue lanzado hasta que descanses.
      </p>
      {lib.lista && catalogo.isSuccess && catalogo.data.length === 0 && (
        <p className="error">El catálogo de conjuros aún no está cargado: de momento solo puedes preparar los que ya tienes en la ficha.</p>
      )}
      {catalogo.error && <p className="error">{catalogo.error.message}</p>}
      {niveles.length === 0 && <p className="hueco">Sin conjuros por día apuntados: que el máster los ponga.</p>}
      {niveles.map((nv) => {
        const total = n(esp[nv]);
        const lleno = usados(nv) >= total;
        const deNivel = elegidos.filter((e) => e.nivel === nv);
        const q = norm(busca.trim());
        const candidatas = opciones.filter((o) => o.nivel === nv && (!q || norm(o.nombre).includes(q) || norm(o.ingles ?? "").includes(q)));
        return (
          <div key={nv} className="nivel-conjuros">
            <h4>Nivel {nv} <span className={lleno ? "lleno" : "tenue-inline"}>· {usados(nv)} de {total}</span></h4>
            <ul className="entradas">
              {deNivel.map((e) => (
                <li key={e.id} className="eleccion">
                  <span className="entrada-nombre">{e.nombre}</span>
                  <button type="button" className="boton chico secundario cuadrado" onClick={() => cambiar(e.id, -1)} aria-label={`Uno menos de ${e.nombre}`}>−</button>
                  <span className="veces">{e.veces}</span>
                  <button type="button" className="boton chico secundario cuadrado" disabled={lleno} onClick={() => cambiar(e.id, 1)} aria-label={`Uno más de ${e.nombre}`}>+</button>
                </li>
              ))}
            </ul>
            {buscando === nv ? (
              <div className="buscar-conjuro">
                <div className="fila">
                  <input className="campo" placeholder="Buscar (en castellano o en inglés)" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
                  <button type="button" className="boton chico secundario" onClick={() => { setBuscando(null); setBusca(""); }}>Cerrar</button>
                </div>
                {catalogo.isPending && lib.lista && <p className="tenue">Cargando la lista…</p>}
                <ul className="entradas opciones">
                  {candidatas.slice(0, 80).map((o) => <OpcionConjuro key={o.id} o={o} lleno={lleno} poner={() => poner(o)} />)}
                </ul>
                {candidatas.length > 80 && <p className="nota">Y {candidatas.length - 80} más: escribe para buscar.</p>}
                {candidatas.length === 0 && !catalogo.isPending && <p className="hueco">Ninguno.</p>}
              </div>
            ) : (
              !lleno && (
                <button type="button" className="boton chico secundario" onClick={() => { setBuscando(nv); setBusca(""); }}>
                  + Añadir de nivel {nv}
                </button>
              )
            )}
          </div>
        );
      })}
      {guardar.error && <p className="error">{guardar.error.message}</p>}
      <div className="fila acciones-preparar">
        <button type="button" className="boton chico secundario" onClick={cerrar} disabled={guardar.isPending}>Cancelar</button>
        <button type="button" className="boton chico" onClick={() => guardar.mutate()} disabled={guardar.isPending}>
          {guardar.isPending ? "Guardando…" : "Guardar lo preparado"}
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- todo -- */

export function ConjurosDia({ f, jugadorId }: { f: FichaDatos; jugadorId: string }) {
  const qc = useQueryClient();
  const libros = librosDe(f);
  const claves = Object.keys(libros);
  const unico = claves.length === 1 ? claves[0] : undefined;
  const items = ordenados(f.conjuros) as Entrada[];
  const [preparando, setPreparando] = useState<string | null>(null);
  const recargar = () => qc.invalidateQueries({ queryKey: ["ficha", jugadorId] });
  const lanzar = useMutation({
    mutationFn: ({ clave, deshacer }: { clave: string; deshacer: boolean }) => lanzarConjuro(jugadorId, clave, deshacer),
    onSettled: recargar,
  });
  const descansar = useMutation({ mutationFn: () => descansarConjuros(jugadorId), onSuccess: recargar });
  const sueltos = items.filter(([, it]) => { const l = libroDe(it, unico); return !l || !libros[l]; });
  const algoLanzado = items.some(([, it]) => n(it.lanzados) > 0) || Object.values(libros).some((l) => Object.values(l.gastados ?? {}).some((x) => n(x) > 0));
  const error = lanzar.error ?? descansar.error;

  return (
    <div className="conjuros-dia">
      {claves.map((k) => (preparando === k ? (
        <Preparar key={k} k={k} lib={libros[k]} items={items} unico={unico} jugadorId={jugadorId} cerrar={() => setPreparando(null)} />
      ) : (
        <LibroDia key={k} k={k} lib={libros[k]} items={items} unico={unico} ocupado={lanzar.isPending || descansar.isPending}
          lanzar={(clave, deshacer) => lanzar.mutate({ clave, deshacer })} preparar={() => setPreparando(k)} />
      )))}
      {sueltos.length > 0 && (
        <ul className="entradas">
          {sueltos.map(([clave, it]) => <li key={clave}><Nombre it={it} /></li>)}
        </ul>
      )}
      {error && <p className="error">{error.message}</p>}
      {preparando === null && (
        <div className="fila descansar">
          <span className="nota">Tras 8 horas de descanso, todo vuelve a estar por lanzar.</span>
          <button
            type="button"
            className="boton chico"
            disabled={descansar.isPending || !algoLanzado}
            onClick={() => confirm("¿Descansar? Todos tus conjuros vuelven a estar por lanzar.") && descansar.mutate()}
          >
            {descansar.isPending ? "Descansando…" : "Descansar"}
          </button>
        </div>
      )}
    </div>
  );
}
