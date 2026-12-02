import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import {
  borrarPublicacion,
  cronicaMaster,
  fichaCompleta,
  inventarioDe,
  listarJugadores,
  publicacionesPendientes,
  publicarComoMaster,
  resolverPublicacion,
  tirarEnPublicacion,
  type EfectoPedido,
  type Jugador,
  type ObjetoDado,
  type Publicacion,
} from "../lib/api";
import { RESULTADOS, TIPOS_PUB, defTipo, type Resultado } from "../lib/cronica";
import { oro } from "../lib/formato";
import { useSesion } from "../lib/sesion";
import { opcionesTirada, SIN_FICHA, sugerir } from "../lib/tiradas";
import { ElegirTirada, extraNum, sinTirada, type Eleccion } from "../components/ElegirTirada";
import { TarjetaPublicacion } from "../components/Publicacion";
import { CabeceraCanal, ChipsCanales, useCanales } from "./Cronica";

/** Todo lo que cambia al resolver. */
const refrescar = (qc: ReturnType<typeof useQueryClient>) =>
  ["cronica-master", "pendientes-cronica", "resumen-master", "jugadores", "inventario"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

/** Las filas leídas de la tabla no traen color ni nombre del destinatario (la RPC del jugador sí). */
const decorar = (p: Publicacion, js: Jugador[]): Publicacion => ({
  ...p,
  color: js.find((j) => j.id === p.jugador_id)?.color ?? null,
  destinatario_nombre: p.destinatario ? js.find((j) => j.id === p.destinatario)?.nombre ?? p.destinatario : null,
});

type Parte = { oro: string; objetos: ObjetoDado[]; traspasos: Record<number, number> };
const parteVacia = (): Parte => ({ oro: "", objetos: [], traspasos: {} });

/** Lo que gana (o pierde) un jugador al resolver: oro, objetos de fuera y objetos del otro. */
function EfectosDe({ quien, otro, parte, cambiar }: { quien: Jugador; otro?: Jugador; parte: Parte; cambiar: (p: Parte) => void }) {
  const inv = useQuery({ queryKey: ["inventario", otro?.id], queryFn: () => inventarioDe(otro!.id), enabled: !!otro });
  const setObj = (i: number, c: Partial<ObjetoDado>) => cambiar({ ...parte, objetos: parte.objetos.map((o, j) => (j === i ? { ...o, ...c } : o)) });
  return (
    <fieldset className="efectos-parte">
      <legend className="quien" style={{ color: quien.color ?? undefined }}>{quien.nombre}</legend>
      <div className="efectos-form">
        <label className="oro-delta">
          <span className="etiqueta">Oro en po (+/−)</span>
          <input className="campo cifra" inputMode="decimal" placeholder="−15" title="En po: 1,5 = 1 po y 5 pp; 0,03 = 3 pc" value={parte.oro} onChange={(e) => cambiar({ ...parte, oro: e.target.value })} />
        </label>
        <span className="nota">Tiene {oro(quien.oro)}</span>
      </div>
      {parte.objetos.map((o, i) => (
        <div key={i} className="item-cabeza">
          <input className="campo" placeholder="Objeto que recibe" value={o.item} onChange={(e) => setObj(i, { item: e.target.value })} />
          <input className="campo cifra total" type="number" min={1} value={o.cantidad} onChange={(e) => setObj(i, { cantidad: Math.max(1, Number(e.target.value) || 1) })} />
          <button type="button" className="quitar" title="Quitar" onClick={() => cambiar({ ...parte, objetos: parte.objetos.filter((_, j) => j !== i) })}>×</button>
        </div>
      ))}
      <button type="button" className="boton chico secundario" onClick={() => cambiar({ ...parte, objetos: [...parte.objetos, { item: "", cantidad: 1 }] })}>
        + Objeto nuevo
      </button>
      {otro && !!inv.data?.length && (
        <div className="traspasos">
          <span className="etiqueta">Recibe del equipo de {otro.nombre}</span>
          {inv.data.filter((it) => it.visible).map((it) => {
            const n = parte.traspasos[it.id] ?? 0;
            return (
              <label key={it.id} className="traspaso">
                <span>{it.item}{it.cantidad > 1 && <span className="tenue-inline"> (tiene {it.cantidad})</span>}</span>
                <input
                  className="campo cifra total"
                  type="number"
                  min={0}
                  max={it.cantidad}
                  value={n}
                  onChange={(e) => cambiar({ ...parte, traspasos: { ...parte.traspasos, [it.id]: Math.max(0, Math.min(it.cantidad, Number(e.target.value) || 0)) } })}
                />
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

/** El máster tira en una publicación que no la traía: por el jugador (con los
    bonificadores de su ficha) o, si no hay personaje, un d20 o una fórmula. Tira el servidor. */
function TirarPor({ p, autor }: { p: Publicacion; autor?: Jugador }) {
  const qc = useQueryClient();
  const ficha = useQuery({ queryKey: ["ficha-completa", autor?.id], queryFn: () => fichaCompleta(autor!.id), enabled: !!autor });
  const opciones = useMemo(() => (autor ? opcionesTirada(ficha.data?.datos) : SIN_FICHA), [autor, ficha.data]);
  const [eleccion, setEleccion] = useState<Eleccion>(sinTirada);
  const tirar = useMutation({
    mutationFn: () => tirarEnPublicacion(p.id, eleccion.que, eleccion.modo, extraNum(eleccion)),
    onSuccess: () => refrescar(qc),
  });
  return (
    <details className="tirar-por">
      <summary className="etiqueta">🎲 Tirar {autor ? `por ${autor.nombre}` : "dados"}</summary>
      <ElegirTirada opciones={opciones} valor={eleccion} cambiar={setEleccion} obligatoria />
      <button type="button" className="boton chico" disabled={!eleccion.que || tirar.isPending} onClick={() => tirar.mutate()}>
        {tirar.isPending ? "Tirando…" : eleccion.modo === "d20" ? "Tirar" : `Tomar ${eleccion.modo}`}
      </button>
      {tirar.error && <p className="error">{tirar.error.message}</p>}
    </details>
  );
}

function Resolver({ p, jugadores, alCerrar }: { p: Publicacion; jugadores: Jugador[]; alCerrar?: () => void }) {
  const qc = useQueryClient();
  const autor = jugadores.find((j) => j.id === p.jugador_id);
  const dest = jugadores.find((j) => j.id === p.destinatario);
  const [resultado, setResultado] = useState<Resultado | "">(defTipo(p.tipo)?.tirada || p.tirada !== null ? "" : "sin_tirada");
  const [cd, setCd] = useState("");
  const cdNum = cd.trim() === "" ? null : Math.max(0, Math.min(100, Number(cd)));
  const ponerCd = (v: string) => {
    setCd(v);
    const n = v.trim() === "" ? null : Number(v);
    const s = sugerir(p.tirada, n, p.que, p.dado, p.modo);
    if (s) setResultado(s);
  };
  const [respuesta, setRespuesta] = useState("");
  const [partes, setPartes] = useState<Record<string, Parte>>({});
  const parte = (id: string) => partes[id] ?? parteVacia();

  const efectos = (): EfectoPedido[] =>
    [autor, dest].filter((j): j is Jugador => !!j).map((j) => {
      const x = parte(j.id);
      return {
        jugador: j.id,
        oro: Number(x.oro.replace(",", ".")) || 0,
        objetos: x.objetos.filter((o) => o.item.trim()),
        traspasos: Object.entries(x.traspasos).filter(([, n]) => n > 0).map(([id, n]) => ({ inventario_id: Number(id), cantidad: n })),
      };
    });

  const responder = useMutation({
    mutationFn: (estado: "resuelta" | "rechazada") =>
      resolverPublicacion(p.id, estado, resultado || null, respuesta, estado === "resuelta" ? efectos() : [], p.dado !== null ? cdNum : null),
    onSuccess: () => {
      refrescar(qc);
      alCerrar?.();
    },
  });

  return (
    <div className="responder">
      {p.tirada === null && <TirarPor p={p} autor={autor} />}
      <div className="escribir-fila">
        {p.dado !== null && (
          <label>
            <span className="etiqueta">CD</span>
            <input className="campo cifra" inputMode="numeric" placeholder="—" value={cd} onChange={(e) => ponerCd(e.target.value.replace(/\D/g, ""))} />
          </label>
        )}
        <label>
          <span className="etiqueta">Resultado</span>
          <select className="campo" value={resultado} onChange={(e) => setResultado(e.target.value as Resultado | "")}>
            <option value="">—</option>
            {RESULTADOS.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
        </label>
      </div>
      <textarea className="campo" rows={3} placeholder="Tu respuesta (la verán en la crónica y en Discord)" value={respuesta} onChange={(e) => setRespuesta(e.target.value)} />
      {autor && <EfectosDe quien={autor} otro={dest} parte={parte(autor.id)} cambiar={(x) => setPartes((ps) => ({ ...ps, [autor.id]: x }))} />}
      {dest && <EfectosDe quien={dest} otro={autor} parte={parte(dest.id)} cambiar={(x) => setPartes((ps) => ({ ...ps, [dest.id]: x }))} />}
      {!autor && <p className="nota">Lo escribió alguien de Discord sin vincular: solo se puede contestar (sin oro ni objetos).</p>}
      <div className="fila acciones-pie">
        {alCerrar && <button type="button" className="boton chico secundario" onClick={alCerrar}>Cancelar</button>}
        <div className="fila">
          <button type="button" className="boton chico secundario" disabled={responder.isPending} onClick={() => responder.mutate("rechazada")}>Rechazar</button>
          <button type="button" className="boton chico" disabled={responder.isPending} onClick={() => responder.mutate("resuelta")}>Resolver</button>
        </div>
      </div>
      {responder.error && <p className="error">{responder.error.message}</p>}
    </div>
  );
}

/** Una publicación del hilo: se puede contestar (aunque no lo pidiera) o borrar. */
function EnHilo({ p, jugadores }: { p: Publicacion; jugadores: Jugador[] }) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const borrar = useMutation({ mutationFn: () => borrarPublicacion(p.id), onSuccess: () => refrescar(qc) });
  const abierta = p.estado === "libre" || p.estado === "pendiente";
  return (
    <TarjetaPublicacion
      p={decorar(p, jugadores)}
      pie={
        abierto ? (
          <Resolver p={p} jugadores={jugadores} alCerrar={() => setAbierto(false)} />
        ) : (
          <div className="fila pub-pie">
            {abierta && <button className="boton chico secundario" onClick={() => setAbierto(true)}>Contestar</button>}
            <button
              className="quitar"
              title="Borrar (también de Discord si salió de aquí)"
              disabled={borrar.isPending}
              onClick={() => confirm("¿Borrar esta publicación?") && borrar.mutate()}
            >
              ×
            </button>
          </div>
        )
      }
    />
  );
}

function EscribirMaster({ canal }: { canal: number }) {
  const qc = useQueryClient();
  const [autor, setAutor] = useState("El máster");
  const [tipo, setTipo] = useState("narracion");
  const [texto, setTexto] = useState("");
  const [privado, setPrivado] = useState(false);
  const [tirada, setTirada] = useState<Eleccion>(sinTirada);
  const enviar = useMutation({
    mutationFn: () => publicarComoMaster(canal, autor.trim() || "El máster", tipo, texto.trim(), privado, tirada.que || null, extraNum(tirada)),
    onSuccess: () => {
      setTexto("");
      setTirada(sinTirada);
      qc.invalidateQueries({ queryKey: ["cronica-master", canal] });
    },
  });
  return (
    <form className="pagina escribir" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) enviar.mutate(); }}>
      <div className="escribir-fila">
        <label>
          <span className="etiqueta">Quién habla</span>
          <input className="campo" maxLength={80} value={autor} onChange={(e) => setAutor(e.target.value)} placeholder="El máster, o un PNJ" />
        </label>
        <label>
          <span className="etiqueta">Qué es</span>
          <select className="campo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {TIPOS_PUB.filter((t) => ["narracion", "charla", "pensamiento", "accion"].includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </label>
      </div>
      <ElegirTirada opciones={SIN_FICHA} valor={tirada} cambiar={setTirada} />
      <textarea className="campo" rows={3} maxLength={4000} placeholder="Lo que pasa…" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <label className="casilla-linea">
        <input type="checkbox" checked={privado} onChange={(e) => setPrivado(e.target.checked)} /> Oculto (solo en el despacho, no sale a Discord)
      </label>
      <button className="boton" disabled={!texto.trim() || enviar.isPending}>{enviar.isPending ? "Publicando…" : "Publicar"}</button>
      {enviar.error && <p className="error">{enviar.error.message}</p>}
    </form>
  );
}

export function MasterCronica() {
  const { sesion, esMaster, comprobando } = useSesion();
  const { canales, activos, canal, elegir } = useCanales();
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: esMaster });
  const ids = activos.map((c) => c.id);
  const pendientes = useQuery({
    queryKey: ["pendientes-cronica", ids],
    queryFn: () => publicacionesPendientes(ids),
    enabled: esMaster && canales.isSuccess,
    refetchInterval: 30_000,
  });
  const hilo = useQuery({
    queryKey: ["cronica-master", canal?.id],
    queryFn: () => cronicaMaster(canal!.id),
    enabled: esMaster && !!canal,
    refetchInterval: 30_000,
  });

  if (comprobando) return <main className="pantalla"><p className="tenue-claro">Comprobando…</p></main>;
  if (!sesion || !esMaster) return <Navigate to="/master" />;

  const js = jugadores.data ?? [];
  const nombreCanal = (id: number) => activos.find((c) => c.id === id)?.nombre ?? "?";
  const pend = pendientes.data ?? [];

  return (
    <main className="pantalla">
      <header className="cabecera">
        <Link to="/master" className="enlace-tenue">← Despacho</Link>
        <h1>Crónica</h1>
        <p className="sub">{pend.length ? `${pend.length} por resolver, de lo más antiguo a lo más nuevo.` : "Nada por resolver."}</p>
      </header>

      {pend.map((p) => (
        <div key={p.id} className="con-quien">
          <span className="quien"># {nombreCanal(p.canal_id)}</span>
          <TarjetaPublicacion p={decorar(p, js)} pie={<Resolver p={p} jugadores={js} />} />
        </div>
      ))}

      {activos.length === 0 && (
        <p className="tenue-claro">No hay canales. Créalos en <Link to="/master/conexiones" className="enlace-tenue">Canales, Discord y Foundry</Link>.</p>
      )}
      <ChipsCanales activos={activos} canal={canal} elegir={elegir} contar={(id) => pend.filter((p) => p.canal_id === id).length} />
      {canal && (
        <>
          <CabeceraCanal canal={canal} />
          {hilo.isLoading && <p className="tenue-claro">Cargando…</p>}
          {hilo.data?.length === 0 && <p className="tenue-claro">Nadie ha escrito aún aquí.</p>}
          {hilo.data?.filter((p) => p.estado !== "pendiente").map((p) => <EnHilo key={p.id} p={p} jugadores={js} />)}
          <EscribirMaster canal={canal.id} />
        </>
      )}
    </main>
  );
}
