import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import { cronicaMaster, listarJugadores, nombrePj, publicacionesPendientes, publicarComoMaster, type Jugador, type Publicacion } from "../lib/api";
import { TIPOS_PUB } from "../lib/cronica";
import { useSesion } from "../lib/sesion";
import { SIN_FICHA } from "../lib/tiradas";
import { ElegirTirada, extraNum, sinTirada, type Eleccion } from "../components/ElegirTirada";
import { TarjetaPublicacion } from "../components/Publicacion";
import { ResumenHilo } from "../components/ResumenHilo";
import { CabeceraCanal, ChipsCanales, useCanales } from "./Cronica";
import { decorar } from "./MasterHilo";

/* La crónica desde el despacho: arriba, los hilos abiertos (los que te
   esperan y los que esperan tiradas); debajo, los hilos de cada canal. Cada
   hilo se abre aparte (MasterHilo), con todo en orden y lo que se puede hacer. */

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
      <span className="etiqueta">Abrir un hilo nuevo</span>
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

/** Los hilos ya cerrados de un canal: aparte y plegados; se cargan al abrirlos. */
function Archivados({ canal, js }: { canal: number; js: Jugador[] }) {
  const [abierto, setAbierto] = useState(false);
  const hilos = useQuery({ queryKey: ["cronica-master", canal, "archivados"], queryFn: () => cronicaMaster(canal, true), enabled: abierto });
  return (
    <details className="pagina plegable archivados" onToggle={(e) => setAbierto((e.target as HTMLDetailsElement).open)}>
      <summary>
        <h2>Hilos archivados</h2>
        <span className="tenue">resueltos o cerrados</span>
      </summary>
      {hilos.isLoading && <p className="tenue">Cargando…</p>}
      {hilos.data?.length === 0 && <p className="tenue">Aún no se ha cerrado ningún hilo aquí.</p>}
      <div className="lista">
        {hilos.data?.slice().reverse().map((p) => <EnLista key={p.id} p={p} js={js} />)}
      </div>
    </details>
  );
}

/** Un hilo en una lista: la publicación que lo abre y su resumen, con el enlace. */
function EnLista({ p, js, canal }: { p: Publicacion; js: Jugador[]; canal?: string }) {
  const nombre = (id: string) => { const j = js.find((x) => x.id === id); return j ? nombrePj(j) : id; };
  return (
    <div className="con-quien">
      {canal && <span className="quien"># {canal}</span>}
      <TarjetaPublicacion
        p={decorar(p, js)}
        pie={<ResumenHilo p={p} nombres={nombre} a={{ to: "/master/cronica/$hiloId", params: { hiloId: String(p.id) } }} />}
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
  const hilos = useQuery({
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
  const abiertas = pendientes.data ?? [];
  const teToca = abiertas.filter((p) => p.estado === "pendiente");
  const esperan = abiertas.filter((p) => p.estado === "espera");
  const nombre = (id: string) => { const j = js.find((x) => x.id === id); return j ? nombrePj(j) : id; };
  const grupos: [string, Publicacion[]][] = [];
  const publicas = teToca.filter((p) => !p.privado);
  if (publicas.length) grupos.push(["🌐 En público", publicas]);
  for (const p of teToca.filter((x) => x.privado)) {
    const quien = (p.participantes ?? []).map((x) => nombre(x.id)).sort().join(" y ") || p.autor;
    const titulo = `🔒 ${quien}`;
    const g = grupos.find(([t]) => t === titulo);
    if (g) g[1].push(p);
    else grupos.push([titulo, [p]]);
  }

  return (
    <main className="pantalla">
      <header className="cabecera">
        <Link to="/master" className="enlace-tenue">← Despacho</Link>
        <h1>Crónica</h1>
        <p className="sub">
          {teToca.length ? `${teToca.length} ${teToca.length === 1 ? "hilo te espera" : "hilos te esperan"}` : "Ningún hilo te espera"}
          {esperan.length ? ` · ${esperan.length} ${esperan.length === 1 ? "espera" : "esperan"} tiradas` : ""}.
        </p>
      </header>

      {/* Lo que te espera, desglosado: lo público por un lado y lo privado de cada PJ (o pareja). */}
      {grupos.map(([titulo, lista]) => (
        <section key={titulo} className="grupo-cola">
          <h2 className="titulo-claro">{titulo} <span className="globo">{lista.length}</span></h2>
          {lista.map((p) => <EnLista key={p.id} p={p} js={js} canal={nombreCanal(p.canal_id)} />)}
        </section>
      ))}
      {esperan.length > 0 && (
        <details className="pagina plegable">
          <summary>
            <h2>Esperan tiradas</h2>
            <span className="tenue">{esperan.length}</span>
          </summary>
          <div className="lista">
            {esperan.map((p) => <EnLista key={p.id} p={p} js={js} canal={nombreCanal(p.canal_id)} />)}
          </div>
        </details>
      )}

      {activos.length === 0 && (
        <p className="tenue-claro">No hay canales. Créalos en <Link to="/master/conexiones" className="enlace-tenue">Canales, Discord y Foundry</Link>.</p>
      )}
      <ChipsCanales activos={activos} canal={canal} elegir={elegir} contar={(id) => teToca.filter((p) => p.canal_id === id).length} />
      {canal && (
        <>
          <CabeceraCanal canal={canal} />
          {hilos.isLoading && <p className="tenue-claro">Cargando…</p>}
          {hilos.data?.length === 0 && <p className="tenue-claro">No hay hilos abiertos aquí.</p>}
          {hilos.data?.map((p) => <EnLista key={p.id} p={p} js={js} />)}
          <EscribirMaster canal={canal.id} />
          <Archivados key={canal.id} canal={canal.id} js={js} />
        </>
      )}
    </main>
  );
}
