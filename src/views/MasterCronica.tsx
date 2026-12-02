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
  contestarPublicacion,
  hilosDe,
  pedirTirada,
  publicarComoMaster,
  resolverPublicacion,
  type EfectoPedido,
  type Jugador,
  type ObjetoDado,
  type Publicacion,
} from "../lib/api";
import { RESULTADOS, TIPOS_PUB, type Resultado } from "../lib/cronica";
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
  para_nombre: p.para ? js.find((j) => j.id === p.para)?.nombre ?? p.para : null,
  responde_a_autor: p.responde_a_autor ?? null,
  responde_a_texto: p.responde_a_texto ?? null,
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

/** Pedir una tirada: a quién (el autor o con quien iba), qué (con los bonificadores
    de su ficha, o una fórmula), los modificadores que pone el máster y la CD,
    oculta o a la vista. La publicación queda esperando a que el jugador tire. */
function PedirTirada({ p, jugadores, alCerrar }: { p: Publicacion; jugadores: Jugador[]; alCerrar: () => void }) {
  const qc = useQueryClient();
  const candidatos = jugadores.filter((j) => j.id === p.jugador_id || j.id === p.destinatario);
  const [para, setPara] = useState(candidatos[0]?.id ?? "");
  const ficha = useQuery({ queryKey: ["ficha-completa", para], queryFn: () => fichaCompleta(para), enabled: !!para });
  const opciones = useMemo(() => opcionesTirada(ficha.data?.datos), [ficha.data]);
  const [eleccion, setEleccion] = useState<Eleccion>(sinTirada);
  const [cd, setCd] = useState("");
  const [cdVisible, setCdVisible] = useState(false);
  const [texto, setTexto] = useState("");
  const pedir = useMutation({
    mutationFn: () =>
      pedirTirada(p.id, para, eleccion.que, eleccion.modo, extraNum(eleccion), cd.trim() === "" ? null : Math.min(100, Number(cd)), cdVisible, texto.trim()),
    onSuccess: () => {
      refrescar(qc);
      alCerrar();
    },
  });
  if (!candidatos.length) return <p className="nota">Lo escribió alguien de Discord sin asignar a un jugador: no hay ficha a la que pedir una tirada.</p>;
  return (
    <div className="form-master">
      <div className="escribir-fila">
        <label>
          <span className="etiqueta">Quién tira</span>
          <select className="campo" value={para} onChange={(e) => { setPara(e.target.value); setEleccion(sinTirada); }}>
            {candidatos.map((j) => <option key={j.id} value={j.id}>{j.nombre}</option>)}
          </select>
        </label>
        <label>
          <span className="etiqueta">CD</span>
          <input className="campo cifra" inputMode="numeric" placeholder="—" value={cd} onChange={(e) => setCd(e.target.value.replace(/\D/g, ""))} />
        </label>
      </div>
      <ElegirTirada opciones={opciones} valor={eleccion} cambiar={setEleccion} obligatoria nota="lo tira el jugador cuando le llegue" />
      <input className="campo" maxLength={300} placeholder="Para qué (p. ej. «Tira Diplomacia para convencer al guardia»)" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <label className="casilla-linea">
        <input type="checkbox" checked={cdVisible} onChange={(e) => setCdVisible(e.target.checked)} /> Enseñar la CD (si no, se ve al cerrar)
      </label>
      <div className="fila">
        <button type="button" className="boton chico secundario" onClick={alCerrar}>Cancelar</button>
        <button type="button" className="boton chico" disabled={!eleccion.que || !para || pedir.isPending} onClick={() => pedir.mutate()}>
          {pedir.isPending ? "Pidiendo…" : "Pedir la tirada"}
        </button>
      </div>
      {pedir.error && <p className="error">{pedir.error.message}</p>}
    </div>
  );
}

/** Contestar sin cerrar: el máster (o un PNJ) responde y la cosa sigue abierta. */
function Contestar({ p, alCerrar }: { p: Publicacion; alCerrar: () => void }) {
  const qc = useQueryClient();
  const [autor, setAutor] = useState("El máster");
  const [texto, setTexto] = useState("");
  const enviar = useMutation({
    mutationFn: () => contestarPublicacion(p.id, texto.trim(), autor.trim() || "El máster"),
    onSuccess: () => {
      refrescar(qc);
      alCerrar();
    },
  });
  return (
    <div className="form-master">
      <input className="campo" maxLength={80} value={autor} onChange={(e) => setAutor(e.target.value)} placeholder="El máster, o un PNJ" aria-label="Quién contesta" />
      <textarea className="campo" rows={3} maxLength={4000} placeholder="Lo que pasa (sin cerrar: el jugador puede seguir)" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="fila">
        <button type="button" className="boton chico secundario" onClick={alCerrar}>Cancelar</button>
        <button type="button" className="boton chico" disabled={!texto.trim() || enviar.isPending} onClick={() => enviar.mutate()}>Contestar</button>
      </div>
      {enviar.error && <p className="error">{enviar.error.message}</p>}
    </div>
  );
}

/** Cerrar: resultado, respuesta, oro y objetos. Si hubo tirada pedida, la CD sugiere el resultado. */
function Resolver({ p, jugadores, hilo, alCerrar }: { p: Publicacion; jugadores: Jugador[]; hilo: Publicacion[]; alCerrar?: () => void }) {
  const qc = useQueryClient();
  const autor = jugadores.find((j) => j.id === p.jugador_id);
  const dest = jugadores.find((j) => j.id === p.destinatario);
  // La última tirada hecha: la del propio mensaje o la última pedida.
  const ref = [...hilo].reverse().find((h) => h.tipo === "peticion" && h.tirada !== null) ?? (p.tirada !== null ? p : undefined);
  const [cd, setCd] = useState(ref?.cd != null ? String(ref.cd) : "");
  const cdNum = cd.trim() === "" ? null : Math.max(0, Math.min(100, Number(cd)));
  const [resultado, setResultado] = useState<Resultado | "">(
    () => (ref ? sugerir(ref.tirada, ref.cd, ref.que, ref.dado, ref.modo) ?? "" : "sin_tirada"),
  );
  const ponerCd = (v: string) => {
    setCd(v);
    const s = ref ? sugerir(ref.tirada, v.trim() === "" ? null : Number(v), ref.que, ref.dado, ref.modo) : null;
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
      resolverPublicacion(p.id, estado, resultado || null, respuesta, estado === "resuelta" ? efectos() : [], ref ? cdNum : null),
    onSuccess: () => {
      refrescar(qc);
      alCerrar?.();
    },
  });

  return (
    <div className="form-master">
      {ref && (
        <p className="nota">
          Tirada: {ref.habilidad} = <b>{ref.tirada}</b>
          {ref.modo === "d20" && ref.dado === 20 && " (20 natural)"}
          {ref.modo === "d20" && ref.dado === 1 && " (1 natural)"}
        </p>
      )}
      <div className="escribir-fila">
        {ref && (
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
      <textarea className="campo" rows={3} placeholder="Qué pasa al final (la verán en la crónica y en Discord)" value={respuesta} onChange={(e) => setRespuesta(e.target.value)} />
      {autor && <EfectosDe quien={autor} otro={dest} parte={parte(autor.id)} cambiar={(x) => setPartes((ps) => ({ ...ps, [autor.id]: x }))} />}
      {dest && <EfectosDe quien={dest} otro={autor} parte={parte(dest.id)} cambiar={(x) => setPartes((ps) => ({ ...ps, [dest.id]: x }))} />}
      {!autor && <p className="nota">Lo escribió alguien de Discord sin asignar: solo se puede contestar (sin oro ni objetos).</p>}
      <div className="fila acciones-pie">
        {alCerrar && <button type="button" className="boton chico secundario" onClick={alCerrar}>Cancelar</button>}
        <div className="fila">
          <button type="button" className="boton chico secundario" disabled={responder.isPending} onClick={() => responder.mutate("rechazada")}>No sale</button>
          <button type="button" className="boton chico" disabled={responder.isPending} onClick={() => responder.mutate("resuelta")}>Resolver</button>
        </div>
      </div>
      {responder.error && <p className="error">{responder.error.message}</p>}
    </div>
  );
}

/** Lo que el máster puede hacer con una publicación abierta: pedir tirada,
    contestar, resolver o darla por vista (sin más). */
function AccionesMaster({ p, jugadores, hilo }: { p: Publicacion; jugadores: Jugador[]; hilo: Publicacion[] }) {
  const qc = useQueryClient();
  const [modo, setModo] = useState<null | "tirada" | "contestar" | "resolver">(null);
  const vista = useMutation({ mutationFn: () => resolverPublicacion(p.id, "vista", null, "", [], null), onSuccess: () => refrescar(qc) });
  const borrar = useMutation({ mutationFn: () => borrarPublicacion(p.id), onSuccess: () => refrescar(qc) });
  const cerrar = () => setModo(null);
  if (modo === "tirada") return <PedirTirada p={p} jugadores={jugadores} alCerrar={cerrar} />;
  if (modo === "contestar") return <Contestar p={p} alCerrar={cerrar} />;
  if (modo === "resolver") return <Resolver p={p} jugadores={jugadores} hilo={hilo} alCerrar={cerrar} />;
  const abierta = p.estado === "libre" || p.estado === "pendiente" || p.estado === "espera";
  return (
    <div className="acciones-master">
      {abierta && p.tipo !== "peticion" && p.tipo !== "narracion" && (
        <>
          <button className="boton chico" onClick={() => setModo("tirada")}>🎲 Pedir tirada</button>
          <button className="boton chico secundario" onClick={() => setModo("contestar")}>Contestar</button>
          <button className="boton chico secundario" onClick={() => setModo("resolver")}>Resolver</button>
          {p.estado !== "libre" && (
            <button className="boton chico secundario" disabled={vista.isPending} title="Cerrar sin sello ni mensaje" onClick={() => vista.mutate()}>Sin más</button>
          )}
        </>
      )}
      <button
        className="quitar derecha"
        title="Borrar (también de Discord si salió de aquí)"
        disabled={borrar.isPending}
        onClick={() => confirm("¿Borrar esta publicación?") && borrar.mutate()}
      >
        ×
      </button>
      {(vista.error ?? borrar.error) && <p className="error">{(vista.error ?? borrar.error)!.message}</p>}
    </div>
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

/** Una publicación abierta con su hilo (peticiones y respuestas) y lo que se puede hacer. */
function Abierta({ p, jugadores, hilo, canal }: { p: Publicacion; jugadores: Jugador[]; hilo: Publicacion[]; canal: string }) {
  return (
    <div className="con-quien">
      <span className="quien"># {canal}</span>
      <TarjetaPublicacion
        p={decorar(p, jugadores)}
        pie={
          <>
            {hilo.length > 0 && (
              <div className="hilo">
                {hilo.map((h) => <TarjetaPublicacion key={h.id} p={decorar(h, jugadores)} />)}
              </div>
            )}
            <AccionesMaster p={p} jugadores={jugadores} hilo={hilo} />
          </>
        }
      />
    </div>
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
    staleTime: 0, // al entrar, siempre lo último (un jugador puede haber tirado hace un momento)
  });
  const abiertas = pendientes.data ?? [];
  const hilos = useQuery({
    queryKey: ["cronica-master", "hilos", abiertas.map((p) => p.id)],
    queryFn: () => hilosDe(abiertas.map((p) => p.id)),
    enabled: esMaster && abiertas.length > 0,
    refetchInterval: 30_000,
    staleTime: 0,
  });
  const hilo = useQuery({
    queryKey: ["cronica-master", canal?.id],
    queryFn: () => cronicaMaster(canal!.id),
    enabled: esMaster && !!canal,
    refetchInterval: 30_000,
    staleTime: 0,
  });

  if (comprobando) return <main className="pantalla"><p className="tenue-claro">Comprobando…</p></main>;
  if (!sesion || !esMaster) return <Navigate to="/master" />;

  const js = jugadores.data ?? [];
  const nombreCanal = (id: number) => activos.find((c) => c.id === id)?.nombre ?? "?";
  const teToca = abiertas.filter((p) => p.estado === "pendiente");
  const esperan = abiertas.filter((p) => p.estado === "espera");
  const hiloDe = (id: number) => (hilos.data ?? []).filter((h) => h.responde_a === id);
  // En el canal, cada respuesta sabe a qué contesta (para el «en respuesta a…»).
  const delCanal = hilo.data ?? [];
  const conPadre = (p: Publicacion): Publicacion => {
    const o = p.responde_a ? delCanal.find((x) => x.id === p.responde_a) ?? abiertas.find((x) => x.id === p.responde_a) : undefined;
    return o ? { ...p, responde_a_autor: o.autor, responde_a_texto: o.texto.slice(0, 140) } : p;
  };

  return (
    <main className="pantalla">
      <header className="cabecera">
        <Link to="/master" className="enlace-tenue">← Despacho</Link>
        <h1>Crónica</h1>
        <p className="sub">
          {teToca.length ? `${teToca.length} te ${teToca.length === 1 ? "espera" : "esperan"}` : "Nada te espera"}
          {esperan.length ? ` · ${esperan.length} ${esperan.length === 1 ? "espera" : "esperan"} una tirada` : ""}.
        </p>
      </header>

      {/* Una sola lista (primero lo que te toca, luego lo que espera una tirada): así, cuando
          el jugador tira y la publicación cambia de estado, no se vuelve a montar y no se pierde
          lo que el máster tuviera a medio escribir. */}
      {[...teToca, ...esperan].map((p) => <Abierta key={p.id} p={p} jugadores={js} hilo={hiloDe(p.id)} canal={nombreCanal(p.canal_id)} />)}

      {activos.length === 0 && (
        <p className="tenue-claro">No hay canales. Créalos en <Link to="/master/conexiones" className="enlace-tenue">Canales, Discord y Foundry</Link>.</p>
      )}
      <ChipsCanales activos={activos} canal={canal} elegir={elegir} contar={(id) => teToca.filter((p) => p.canal_id === id).length} />
      {canal && (
        <>
          <CabeceraCanal canal={canal} />
          {hilo.isLoading && <p className="tenue-claro">Cargando…</p>}
          {delCanal.length === 0 && hilo.isSuccess && <p className="tenue-claro">Nadie ha escrito aún aquí.</p>}
          {delCanal
            .filter((p) => p.estado !== "pendiente" && p.estado !== "espera")
            .map((p) => (
              <TarjetaPublicacion key={p.id} p={decorar(conPadre(p), js)} pie={<AccionesMaster p={p} jugadores={js} hilo={[]} />} />
            ))}
          <EscribirMaster canal={canal.id} />
        </>
      )}
    </main>
  );
}
