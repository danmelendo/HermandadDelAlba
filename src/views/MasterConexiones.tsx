import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import {
  actoresFoundry,
  atarDiscord,
  autoresDiscord,
  borrarPnj,
  nombrePj,
  guardarPnj,
  pnjsMaster,
  pjYJugador,
  canalesDiscord,
  colaFoundry,
  conexionesFoundry,
  guardada as esGuardada,
  guardarCanal,
  listarCanales,
  listarJugadores,
  nuevaClaveFoundry,
  quitarConexion,
  reintentarFoundry,
  renombrarConexion,
  vincularActor,
  vincularAutorDiscord,
  type Canal,
  type CanalDiscord,
  type Jugador,
  type Pnj,
} from "../lib/api";
import { CAMPANA } from "../lib/campana";
import { haceCuanto } from "../lib/formato";
import { ESCENAS } from "../lib/escenas";
import { useSesion } from "../lib/sesion";
import { usePnjsConFicha } from "../components/QuienHabla";

/* Lo que une la web con fuera:
   · los canales de la crónica y su canal de Discord,
   · quién es quién en Discord,
   · Foundry: cada Foundry conectado (el de la campaña y los de otros másteres) con
     su clave, qué actor es de qué ficha y la cola de cambios. */

/** Un PNJ del canal: cuál es (uno con ficha), quién es (lo ve el jugador) y si se ve. */
function FilaPnj({ canal, n, ocupados = [], alGuardar }: { canal: number; n?: Pnj; ocupados?: string[]; alGuardar: () => void }) {
  const fichas = usePnjsConFicha().filter((j) => !ocupados.includes(j.id));
  const [ficha, setFicha] = useState("");
  const nombre = n ? n.nombre : nombrePj(fichas.find((j) => j.id === ficha) ?? { nombre: "" });
  const [descripcion, setDescripcion] = useState(n?.descripcion ?? "");
  const [visible, setVisible] = useState(n?.visible ?? true);
  const guardar = useMutation({
    mutationFn: () => guardarPnj({ id: n?.id, canal_id: canal, nombre: nombre.trim(), descripcion: descripcion.trim() || null, visible, jugador_id: n ? undefined : ficha }),
    onSuccess: () => {
      if (!n) { setFicha(""); setDescripcion(""); setVisible(true); }
      alGuardar();
    },
  });
  const borrar = useMutation({ mutationFn: () => borrarPnj(n!.id), onSuccess: alGuardar });
  // Nuevo: solo los PNJ con ficha que aún no están en el canal.
  if (!n && !fichas.length) return <p className="nota">No quedan PNJ con ficha por añadir (se crean en el despacho, con «PNJs»).</p>;
  return (
    <form className="pnj-fila" onSubmit={(e) => { e.preventDefault(); if (nombre.trim()) guardar.mutate(); }}>
      {n ? (
        <span className="pnj-nombre">{n.nombre}{!n.jugador_id && <span className="tenue-inline"> (sin ficha)</span>}</span>
      ) : (
        <select className="campo" aria-label="PNJ que añadir" value={ficha} onChange={(e) => setFicha(e.target.value)}>
          <option value="">— Añadir un PNJ con ficha —</option>
          {fichas.map((j) => <option key={j.id} value={j.id}>{nombrePj(j)}</option>)}
        </select>
      )}
      <input className="campo" maxLength={300} placeholder="Quién es, en una línea (lo ven los jugadores)" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
      <div className="fila">
        <label className="casilla-linea"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> Visible para los jugadores</label>
        <button className="boton chico" disabled={!nombre.trim() || guardar.isPending}>{n ? "Guardar" : "Añadir PNJ"}</button>
        {n && (
          <button type="button" className="boton chico secundario" disabled={borrar.isPending}
            onClick={() => confirm(`¿Borrar a ${n.nombre}? Los hilos donde sale no cambian.`) && borrar.mutate()}>
            Borrar
          </button>
        )}
      </div>
      {(guardar.error || borrar.error) && <p className="error">{(guardar.error ?? borrar.error)!.message}</p>}
    </form>
  );
}

/** Los PNJ de un canal: a quién pueden dirigirse los jugadores ahí (solo los visibles). */
function PnjsCanal({ canal }: { canal: number }) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const pnjs = useQuery({ queryKey: ["pnjs-master", canal], queryFn: () => pnjsMaster(canal), enabled: abierto });
  const refrescar = () => ["pnjs-master", "pnjs"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  return (
    <details className="pnjs-canal" onToggle={(e) => setAbierto((e.target as HTMLDetailsElement).open)}>
      <summary className="etiqueta">🎭 PNJ de este canal{pnjs.data ? ` (${pnjs.data.filter((n) => n.visible).length} visibles de ${pnjs.data.length})` : ""}</summary>
      <p className="nota">Los PNJ con ficha que pongas aquí (y estén visibles) salen a los jugadores en «Con quién» al escribir en este canal, para que digan a quién se dirigen.</p>
      {pnjs.data?.map((n) => <FilaPnj key={n.id} canal={canal} n={n} alGuardar={refrescar} />)}
      <FilaPnj canal={canal} ocupados={(pnjs.data ?? []).map((n) => n.jugador_id).filter((x): x is string => !!x)} alGuardar={refrescar} />
    </details>
  );
}

function FilaCanal({ c, discord }: { c?: Canal; discord?: CanalDiscord }) {
  const qc = useQueryClient();
  const [nombre, setNombre] = useState(c?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(c?.descripcion ?? "");
  const [orden, setOrden] = useState(String(c?.orden ?? 0));
  const [tablon, setTablon] = useState(c?.tablon ?? false);
  const [activo, setActivo] = useState(c?.activo ?? true);
  const [esc, setEsc] = useState(c?.escena ?? "");
  const [musica, setMusica] = useState(c?.musica ?? "");
  const [channel, setChannel] = useState(discord?.channel_id ?? "");
  const guardar = useMutation({
    mutationFn: async () => {
      await guardarCanal({ id: c?.id, campana_id: CAMPANA, nombre: nombre.trim(), descripcion: descripcion.trim() || null, orden: Number(orden) || 0, tablon, activo, escena: esc || null, musica: musica.trim() || null });
      if (c && channel.trim() !== (discord?.channel_id ?? "")) await atarDiscord(c.id, channel);
    },
    onSuccess: () => {
      ["canales", "canales-discord"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (!c) { setNombre(""); setDescripcion(""); }
    },
  });

  return (
    <div className="canal-bloque">
    <form className="canal-fila" onSubmit={(e) => { e.preventDefault(); if (nombre.trim()) guardar.mutate(); }}>
      <div className="rejilla-campos">
        <label><span className="etiqueta">Canal</span><input className="campo" maxLength={60} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Taberna" /></label>
        <label>
          <span className="etiqueta">Fondo</span>
          <select className="campo" value={esc} onChange={(e) => setEsc(e.target.value)}>
            <option value="">Ninguna</option>
            {Object.values(ESCENAS).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </label>
        <label><span className="etiqueta">Orden</span><input className="campo cifra" inputMode="numeric" value={orden} onChange={(e) => setOrden(e.target.value.replace(/[^0-9-]/g, ""))} /></label>
        {c && (
          <label>
            <span className="etiqueta">ID del canal de Discord</span>
            <input className="campo cifra" inputMode="numeric" placeholder="Sin Discord" value={channel} onChange={(e) => setChannel(e.target.value.replace(/\D/g, ""))} />
          </label>
        )}
      </div>
      <input className="campo" maxLength={300} placeholder="Descripción (opcional)" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
      <input className="campo" type="url" maxLength={500} placeholder="Música de ambiente: enlace https a un mp3/ogg o a YouTube (opcional)" value={musica} onChange={(e) => setMusica(e.target.value)} />
      <div className="fila">
        <label className="casilla-linea"><input type="checkbox" checked={tablon} onChange={(e) => setTablon(e.target.checked)} /> Anuncia las misiones</label>
        {c && <label className="casilla-linea"><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Abierto</label>}
        <button className="boton chico" disabled={!nombre.trim() || guardar.isPending}>{c ? "Guardar" : "Añadir canal"}</button>
      </div>
      {discord && (
        <p className="nota">
          {discord.webhook_url ? "Conectado a Discord" : "Discord: esperando a la función (se conecta en menos de un minuto)"}
          {discord.leido_at && ` · leído ${haceCuanto(discord.leido_at)}`}
        </p>
      )}
      {guardar.error && <p className="error">{guardar.error.message}</p>}
    </form>
    {c && <PnjsCanal canal={c.id} />}
    </div>
  );
}

/** guardadas: también las fichas guardadas de alguien de alta (un personaje de Foundry puede ser una de ellas). */
function ElegirJugador({ valor, jugadores, onCambio, ocupado, guardadas }: { valor: string | null; jugadores: Jugador[]; onCambio: (id: string | null) => void; ocupado?: boolean; guardadas?: boolean }) {
  const lista = jugadores.filter((j) => j.activo || j.id === valor || (guardadas && esGuardada(j, jugadores)));
  const marca = (j: Jugador) => (j.activo ? "" : esGuardada(j, jugadores) ? " (guardada)" : " (de baja)");
  return (
    <select className="campo" value={valor ?? ""} disabled={ocupado} onChange={(e) => onCambio(e.target.value || null)}>
      <option value="">— Nadie —</option>
      {lista.map((j) => <option key={j.id} value={j.id}>{pjYJugador(j)}{marca(j)}</option>)}
    </select>
  );
}

function Discord({ jugadores }: { jugadores: Jugador[] }) {
  const qc = useQueryClient();
  const autores = useQuery({ queryKey: ["autores-discord"], queryFn: autoresDiscord, refetchInterval: 60_000 });
  const vincular = useMutation({
    mutationFn: ({ id, j }: { id: string; j: string | null }) => vincularAutorDiscord(id, j),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["autores-discord"] }),
  });
  return (
    <section className="pagina">
      <h2>Quién es quién en Discord</h2>
      <p className="nota">Aparece aquí cualquiera que haya escrito en un canal conectado. Lo que escriba alguien sin jugador asignado sale con su nombre de Discord, pero no puede recibir oro ni objetos.</p>
      {autores.data?.length === 0 && <p className="tenue">Todavía no ha escrito nadie.</p>}
      {autores.data?.map((a) => (
        <div key={a.discord_id} className="fila vinculo">
          <span>{a.nombre} <span className="tenue-inline">· {haceCuanto(a.visto_at)}</span></span>
          <ElegirJugador valor={a.jugador_id} jugadores={jugadores} ocupado={vincular.isPending} onCambio={(j) => vincular.mutate({ id: a.discord_id, j })} />
        </div>
      ))}
      {vincular.error && <p className="error">{vincular.error.message}</p>}
    </section>
  );
}

function Foundry({ jugadores }: { jugadores: Jugador[] }) {
  const qc = useQueryClient();
  const [clave, setClave] = useState<{ de: string; clave: string } | null>(null);
  const [nombreNuevo, setNombreNuevo] = useState("");
  const conexiones = useQuery({ queryKey: ["conexiones-foundry"], queryFn: () => conexionesFoundry(CAMPANA), refetchInterval: 60_000 });
  const actores = useQuery({ queryKey: ["actores-foundry"], queryFn: () => actoresFoundry(CAMPANA), refetchInterval: 60_000 });
  const cola = useQuery({ queryKey: ["cola-foundry"], queryFn: () => colaFoundry(jugadores.map((j) => j.id)), refetchInterval: 60_000 });
  const recargar = () => {
    qc.invalidateQueries({ queryKey: ["conexiones-foundry"] });
    qc.invalidateQueries({ queryKey: ["actores-foundry"] });
  };
  const generar = useMutation({
    mutationFn: ({ que }: { de: string; que: Parameters<typeof nuevaClaveFoundry>[1] }) => nuevaClaveFoundry(CAMPANA, que),
    onSuccess: (c, { de }) => { setClave({ de, clave: c }); setNombreNuevo(""); recargar(); },
  });
  const renombrar = useMutation({ mutationFn: ({ id, nombre }: { id: number; nombre: string }) => renombrarConexion(id, nombre), onSuccess: recargar });
  const quitar = useMutation({ mutationFn: (id: number) => quitarConexion(id), onSuccess: recargar });
  const vincular = useMutation({
    mutationFn: ({ conexion, actor, j }: { conexion: number; actor: string; j: string | null }) => vincularActor(conexion, actor, j),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["actores-foundry"] }),
  });
  const reintentar = useMutation({
    mutationFn: ({ id, descartar }: { id: number; descartar: boolean }) => reintentarFoundry(id, descartar),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cola-foundry"] }),
  });
  const nombre = (id: string) => jugadores.find((j) => j.id === id)?.nombre ?? id;
  const esperando = (cola.data ?? []).filter((o) => !o.error);
  const fallidas = (cola.data ?? []).filter((o) => o.error);
  const lista = conexiones.data ?? [];
  const varios = lista.length > 1;
  const nuevo = nombreNuevo.trim();

  return (
    <section className="pagina">
      <h2>Foundry</h2>
      <ol className="pasos">
        <li>En Foundry: Configuración → Módulos → <b>Instalar módulo</b>, y en «URL del manifiesto» pega <code>https://danmelendo.github.io/HermandadDelAlba/foundry/module.json</code>.</li>
        <li>Actívalo en el mundo (Gestionar módulos → «La Hermandad del Alba · sincronización»).</li>
        <li>Genera aquí la clave de ese Foundry y pégala en Configurar ajustes → Ajustes de módulos, en el navegador de su máster.</li>
        <li>Al abrir el mundo, sus personajes de jugador aparecen abajo: di de qué ficha es cada uno.</li>
      </ol>
      <p className="nota">
        Desde ese momento: lo que cambia en Foundry llega a la app, y el oro, los PG y los objetos que cambian en la app llegan a Foundry
        (los objetos, desde los compendios, con sus estadísticas). Con Foundry apagado, los cambios esperan en la cola. Quien no use el
        módulo puede seguir trayendo su ficha subiendo el JSON exportado.
      </p>
      <p className="nota">
        <b>Otro máster, otro Foundry.</b> Si alguien lleva en su propio Foundry personajes que pasan por la sede (el mismo mundo de campaña),
        conéctalo también con «Otro Foundry»: cada uno tiene su clave y cada ficha se sincroniza con el suyo. De los otros solo llegan
        personajes; el tablón, los cofres y el Codex son del principal.
      </p>

      <h3 className="subtitulo">Foundry conectados</h3>
      {conexiones.data && lista.length === 0 && <p className="nota">Ninguno todavía.</p>}
      {clave && (
        <p className="clave-nueva">
          <span className="nota">Clave de «{clave.de}»:</span>
          <code>{clave.clave}</code>
          <span className="nota">Cópiala ahora: no se vuelve a enseñar. Va en la configuración del módulo, en el navegador del máster de ese Foundry.</span>
        </p>
      )}
      {lista.map((c) => (
        <div key={c.id} className="conexion-foundry">
          <div className="fila">
            <span className="jugador-nombre">{c.nombre}</span>
            {c.principal ? <span className="sello principal">Principal</span> : <span className="sello">Solo personajes</span>}
          </div>
          <p className="nota">
            Clave creada {haceCuanto(c.creada_at)}{c.usada_at ? ` · último uso ${haceCuanto(c.usada_at)}` : " · sin usar todavía"}.
            {" "}{((n) => `${n} ${n === 1 ? "personaje" : "personajes"}`)(actores.data?.filter((a) => a.conexion_id === c.id).length ?? 0)}.
          </p>
          <div className="fila-botones">
            <button className="boton chico secundario" disabled={generar.isPending}
              onClick={() => confirm(`¿Generar otra clave para «${c.nombre}»? La anterior deja de valer.`) && generar.mutate({ de: c.nombre, que: { conexion: c.id } })}>
              Generar otra clave
            </button>
            <button className="boton chico secundario" disabled={renombrar.isPending}
              onClick={() => { const n = prompt("Nombre de este Foundry", c.nombre)?.trim(); if (n && n !== c.nombre) renombrar.mutate({ id: c.id, nombre: n.slice(0, 60) }); }}>
              Renombrar
            </button>
            {!c.principal && (
              <button className="boton chico secundario derecha" disabled={quitar.isPending}
                onClick={() => confirm(`¿Desconectar «${c.nombre}»? Su clave deja de valer y sus personajes dejan de sincronizarse (las fichas se quedan como están).`) && quitar.mutate(c.id)}>
                Desconectar
              </button>
            )}
          </div>
        </div>
      ))}
      {conexiones.data && (
        <div className="fila nuevo-foundry">
          <input className="campo" aria-label="Nombre del Foundry" maxLength={60} placeholder={lista.length ? "Foundry de otro máster" : "Foundry de la Hermandad"}
            value={nombreNuevo} onChange={(e) => setNombreNuevo(e.target.value)} />
          <button className="boton chico secundario" disabled={generar.isPending}
            onClick={() => {
              const n = nuevo || (lista.length ? "Foundry de otro máster" : "Foundry de la Hermandad");
              generar.mutate({ de: n, que: { nombre: n, principal: lista.length === 0 } });
            }}>
            {lista.length ? "+ Otro Foundry" : "Generar clave"}
          </button>
        </div>
      )}
      {generar.error && <p className="error">{generar.error.message}</p>}
      {renombrar.error && <p className="error">{renombrar.error.message}</p>}
      {quitar.error && <p className="error">{quitar.error.message}</p>}

      <h3 className="subtitulo">Personajes de Foundry</h3>
      {actores.data?.length === 0 && <p className="tenue">El módulo aún no ha subido ningún personaje.</p>}
      {lista.map((c) => {
        const suyos = (actores.data ?? []).filter((a) => a.conexion_id === c.id);
        if (!suyos.length) return null;
        return (
          <div key={c.id}>
            {varios && <p className="etiqueta actores-de">{c.nombre}</p>}
            {suyos.map((a) => (
              <div key={a.actor_id} className="fila vinculo">
                <span>{a.nombre} <span className="tenue-inline">· {haceCuanto(a.visto_at)}</span></span>
                <ElegirJugador valor={a.jugador_id} jugadores={jugadores} guardadas ocupado={vincular.isPending} onCambio={(j) => vincular.mutate({ conexion: c.id, actor: a.actor_id, j })} />
              </div>
            ))}
          </div>
        );
      })}
      <p className="nota">Cada ficha va con un solo personaje de Foundry. También las guardadas: siguen al día aunque no sean la principal.</p>
      {vincular.error && <p className="error">{vincular.error.message}</p>}

      <h3 className="subtitulo">Cola hacia Foundry</h3>
      <p className="nota">{esperando.length === 0 ? "Nada esperando." : `${esperando.length} ${esperando.length === 1 ? "cambio espera" : "cambios esperan"} a que se encienda su Foundry.`}</p>
      {fallidas.map((o) => (
        <div key={o.id} className="fila vinculo">
          <span>
            {nombre(o.jugador_id)} · {o.op} <span className="error">{o.error}</span>
          </span>
          <span className="fila">
            <button className="boton chico secundario" onClick={() => reintentar.mutate({ id: o.id, descartar: false })}>Reintentar</button>
            <button className="boton chico secundario" onClick={() => reintentar.mutate({ id: o.id, descartar: true })}>Descartar</button>
          </span>
        </div>
      ))}
    </section>
  );
}

export function MasterConexiones() {
  const { sesion, esMaster, comprobando } = useSesion();
  const canales = useQuery({ queryKey: ["canales"], queryFn: () => listarCanales(CAMPANA), enabled: esMaster });
  const discord = useQuery({ queryKey: ["canales-discord"], queryFn: canalesDiscord, enabled: esMaster, refetchInterval: 60_000 });
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: esMaster });

  if (comprobando) return <main className="pantalla"><p className="tenue-claro">Comprobando…</p></main>;
  if (!sesion || !esMaster) return <Navigate to="/master" />;

  return (
    <main className="pantalla">
      <header className="cabecera">
        <Link to="/master" className="enlace-tenue">← Despacho</Link>
        <h1>Canales, Discord y Foundry</h1>
      </header>

      <section className="pagina">
        <h2>Canales</h2>
        <p className="nota">
          Para atar un canal a Discord: en Discord, Ajustes → Avanzado → Modo desarrollador; luego clic derecho en el canal → Copiar ID del canal.
          Desde ese momento lo que se escribe aquí sale allí, y lo que se escribe allí llega aquí en menos de un minuto. Allí se puede empezar con
          «accion:», «comercio:», «prueba:»… para darle tipo.
        </p>
        {canales.data?.map((c) => <FilaCanal key={c.id} c={c} discord={discord.data?.find((d) => d.canal_id === c.id)} />)}
        <h3 className="subtitulo">Nuevo canal</h3>
        <FilaCanal />
      </section>

      {jugadores.data && <Discord jugadores={jugadores.data} />}
      {jugadores.data && <Foundry jugadores={jugadores.data} />}
    </main>
  );
}
