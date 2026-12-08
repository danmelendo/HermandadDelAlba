import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { imagenesPorAprobar, informesMisionMaster, listarCanales, listarJugadores, listarPreguntas, publicacionesPendientes, conocidosMaster, resumenMaster, ritmo, tiempoLibreMaster, votacionesAbiertas, deBaja, fichasDe, type Jugador } from "../lib/api";
import { quedan } from "../components/Votacion";
import { vencido } from "../components/Espera";
import { CAMPANA } from "../lib/campana";
import { oro } from "../lib/formato";
import { useSesion } from "../lib/sesion";
import { supabase } from "../lib/supabase";
import { Retrato } from "../components/Retrato";
import { Emblema } from "../components/Emblema";
import { Avisos } from "../components/Avisos";

/* Supabase Auth exige correo. El máster entra con un nombre corto ("Dan")
   que se traduce a <nombre>@roleros.local; un correo completo también vale. */
const aCorreo = (usuario: string) => {
  const u = usuario.trim().toLowerCase();
  return u.includes("@") ? u : `${u}@roleros.local`;
};

function Login() {
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);

  return (
    <form
      className="tarjeta"
      onSubmit={async (e) => {
        e.preventDefault();
        setEntrando(true);
        setError(null);
        const { error } = await supabase.auth.signInWithPassword({ email: aCorreo(usuario), password: clave });
        setEntrando(false);
        if (error) setError(error.message === "Invalid login credentials" ? "Usuario o contraseña incorrectos" : error.message);
      }}
    >
      <h2>Entrar como máster</h2>
      <input className="campo" type="text" autoCapitalize="none" autoComplete="username" placeholder="Usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} />
      <input className="campo" type="password" autoComplete="current-password" placeholder="Contraseña" value={clave} onChange={(e) => setClave(e.target.value)} />
      <button className="boton" disabled={entrando || !usuario.trim() || !clave}>{entrando ? "Entrando…" : "Entrar"}</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export function Master() {
  const { sesion, esMaster, comprobando } = useSesion();
  const qc = useQueryClient();
  const todos = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: esMaster });
  const deCampana = todos.data;
  const resumen = useQuery({ queryKey: ["resumen-master"], queryFn: resumenMaster, enabled: esMaster, refetchInterval: 60_000 });
  const canales = useQuery({ queryKey: ["canales"], queryFn: () => listarCanales(CAMPANA), enabled: esMaster });
  const ids = (canales.data ?? []).map((c) => c.id);
  const pendientes = useQuery({
    queryKey: ["pendientes-cronica", ids],
    queryFn: () => publicacionesPendientes(ids),
    enabled: esMaster && canales.isSuccess,
    refetchInterval: 60_000,
  });
  // Lo que espera una tirada no le toca al máster.
  const teToca = (pendientes.data ?? []).filter((p) => p.estado === "pendiente");
  const imagenes = useQuery({ queryKey: ["imagenes-por-aprobar"], queryFn: imagenesPorAprobar, enabled: esMaster, refetchInterval: 60_000 });
  const nImagenes = imagenes.data?.length ?? 0;
  const nPend = teToca.length + nImagenes;
  const publicas = teToca.filter((p) => !p.privado).length;
  // Privadas, por quién las abrió (el nombre del personaje, que es el autor).
  const privadas = Object.entries(teToca.filter((p) => p.privado).reduce<Record<string, number>>((acc, p) => {
    acc[p.autor] = (acc[p.autor] ?? 0) + 1;
    return acc;
  }, {}));
  const preguntas = useQuery({ queryKey: ["preguntas", CAMPANA], queryFn: () => listarPreguntas(CAMPANA), enabled: esMaster });
  // El ritmo: hilos que esperan a jugadores (y cuántos con el plazo vencido) y quién no tiene avisos.
  const ritmoQ = useQuery({ queryKey: ["ritmo"], queryFn: ritmo, enabled: esMaster, refetchInterval: 120_000 });
  const rd = ritmoQ.data;
  // El tiempo libre: si hay uno abierto, cuántas semanas esperan a que las apruebes.
  const tiempoQ = useQuery({ queryKey: ["tiempo-master"], queryFn: tiempoLibreMaster, enabled: esMaster, refetchInterval: 120_000 });
  const tl = tiempoQ.data;
  // Quién es quién: cuántos PNJ y las notas de los jugadores de la última semana.
  const genteQ = useQuery({ queryKey: ["conocidos-master"], queryFn: conocidosMaster, enabled: esMaster, refetchInterval: 300_000 });
  const nConocidos = genteQ.data?.conocidos.length ?? 0;
  // Las votaciones sin cerrar: una tarjeta cada una, hasta que el máster la cierre.
  const votQ = useQuery({ queryKey: ["votaciones-abiertas"], queryFn: votacionesAbiertas, enabled: esMaster, refetchInterval: 120_000 });
  // Los encargos entregados que esperan tu visto bueno.
  const infQ = useQuery({ queryKey: ["informes-mision-master"], queryFn: informesMisionMaster, enabled: esMaster, refetchInterval: 120_000 });
  const infPend = (infQ.data ?? []).filter((x) => x.estado === "pendiente");
  const notasRecientes = (genteQ.data?.conocidos ?? []).reduce((t, c) => t + c.notas.filter((n) => Date.now() - Date.parse(n.updated_at) < 7 * 86_400_000).length, 0);
  const tlPendientes = tl?.semanas.filter((s) => s.estado === "pendiente").length ?? 0;
  const tlSinRepartir = tl?.periodo ? tl.jugadores.reduce((t, j) => t + tl.periodo!.semanas - tl.semanas.filter((s) => s.jugador_id === j.id).length, 0) : 0;
  const esperas = (rd?.hilos ?? []).flatMap((h) => h.espera.pj.filter(() => h.master_dentro || h.espera.pj.some((x) => x.por === "tirada")));
  const nVencidos = esperas.filter((x) => vencido(x.desde, rd!.plazo_horas)).length;
  const sinAvisos = (rd?.jugadores ?? []).filter((j) => !j.avisos).map((j) => j.nombre);
  const metaRitmo = [
    esperas.length ? `${esperas.length} ${esperas.length === 1 ? "espera" : "esperas"} a jugadores` : "Nadie se ha quedado atrás",
    nVencidos ? `⌛ ${nVencidos} con el plazo vencido` : "",
    sinAvisos.length ? `🔕 sin avisos: ${sinAvisos.join(", ")}` : "",
  ].filter(Boolean).join(" · ");
  // De baja: personas sin ninguna ficha activa (las guardadas de alguien de alta no cuentan).
  const nDeBaja = new Set((deCampana ?? []).filter((j) => deBaja(j, deCampana ?? [])).map((j) => j.persona)).size;

  // Tarjeta de un jugador (o de una ficha de PNJ) en el despacho.
  const tarjeta = (j: Jugador) => {
    const r = resumen.data?.[j.id];
    // La clase de Foundry ya trae el nivel ("Clériga 3", "Guerrero 2 / Pícaro 1").
    const nivel = r?.nivel && !/\d/.test(r.clase ?? "") ? ` ${r.nivel}` : "";
    const pj = r?.nombre ? `${r.nombre}${r.clase ? `, ${r.clase}` : ""}${nivel}` : "Sin ficha";
    const estado = r?.asignada === undefined ? "" : r.asignada ? " · asignada" : " · sin asignar";
    const otras = fichasDe(j, deCampana ?? []).length - 1;
    return (
      <Link key={j.id} to="/master/$jugadorId" params={{ jugadorId: j.id }} className="pagina jugador con-retrato" style={{ borderLeftColor: j.color ?? undefined }}>
        <Retrato jugadorId={j.id} />
        <span className="jugador-datos">
          <span className="fila">
            <span className="jugador-nombre">{j.nombre}</span>
          </span>
          <span className="jugador-pj">{pj}{estado}</span>
          <span className="jugador-meta">
            {oro(j.oro)}
            {!!preguntas.data?.length && ` · Registro ${r?.respuestas ?? 0}/${preguntas.data.length}`}
            {otras > 0 && ` · ${otras} ${otras === 1 ? "ficha guardada" : "fichas guardadas"}`}
          </span>
        </span>
      </Link>
    );
  };
  const pnjs = (deCampana ?? []).filter((j) => j.activo && j.pnj);
  const [verPnjs, setVerPnjs] = useState(false);

  return (
    <main className="pantalla">
      <header className="cabecera fila">
        <div>
          <Link to="/" className="enlace-tenue">← Inicio</Link>
          <div className="cabecera-despacho">
            <Emblema tam={40} />
            <h1>Despacho</h1>
          </div>
        </div>
        {sesion && (
          <button className="boton chico claro" onClick={async () => { await supabase.auth.signOut(); qc.clear(); }}>
            Salir
          </button>
        )}
      </header>

      {comprobando && <p className="tenue-claro">Comprobando…</p>}
      {!comprobando && !sesion && <Login />}
      {!comprobando && sesion && !esMaster && (
        <p className="error-claro">Esta cuenta no es máster de la Hermandad. Añádela a <code>masters_campana</code>.</p>
      )}

      {esMaster && (
        <>
          <Avisos master />
          {/* Arriba, solo lo que pide algo: la crónica siempre; el ritmo, el tiempo libre, los informes y las votaciones, si tienen. */}
          <Link to="/master/cronica" className={`pagina contador ${nPend ? "hay" : ""}`}>
            <span className="contador-num">{nPend}</span>
            <span>
              <span className="jugador-nombre">Crónica</span>
              <span className="jugador-meta">
                {nPend === 0
                  ? "Nada por resolver"
                  : [
                      publicas ? `Públicas: ${publicas}` : "",
                      privadas.length ? `Privadas: ${privadas.map(([q, n]) => `${q} ${n}`).join(", ")}` : "",
                      nImagenes ? `📷 ${nImagenes} ${nImagenes === 1 ? "imagen" : "imágenes"} por aprobar` : "",
                    ].filter(Boolean).join(" · ")}
              </span>
            </span>
          </Link>

          {nVencidos > 0 && (
            <Link to="/master/ritmo" className="pagina contador hay">
              <span className="contador-num">{nVencidos}</span>
              <span>
                <span className="jugador-nombre">Ritmo</span>
                <span className="jugador-meta">{metaRitmo}</span>
              </span>
            </Link>
          )}

          {tl?.periodo && (
            <Link to="/master/tiempo" className={`pagina contador ${tlPendientes ? "hay" : ""}`}>
              <span className="contador-num">{tlPendientes || "🕯️"}</span>
              <span>
                <span className="jugador-nombre">Tiempo libre</span>
                <span className="jugador-meta">
                  {[tl.periodo.titulo, tlPendientes ? `${tlPendientes} ${tlPendientes === 1 ? "semana" : "semanas"} por aprobar` : "nada por aprobar", tlSinRepartir ? `${tlSinRepartir} sin repartir` : ""].filter(Boolean).join(" · ")}
                </span>
              </span>
            </Link>
          )}

          {infPend.length > 0 && (
            <Link to="/master/tablon" search={{ ver: "informes" }} className="pagina contador hay">
              <span className="contador-num">{infPend.length}</span>
              <span>
                <span className="jugador-nombre">📜 {infPend.length === 1 ? "Informe de misión" : "Informes de misión"}</span>
                <span className="jugador-meta">Por revisar: {infPend.map((x) => x.titulo).join(" · ")}</span>
              </span>
            </Link>
          )}

          {(votQ.data ?? []).map((v) => {
            const vencida = Date.parse(v.cierra_at) <= Date.now();
            return (
              <Link key={v.id} to="/master/cronica/$hiloId" params={{ hiloId: String(v.raiz_id) }} className={`pagina contador ${vencida || v.votos === v.votantes ? "hay" : ""}`}>
                <span className="contador-num">{v.votos}/{v.votantes}</span>
                <span>
                  <span className="jugador-nombre">🗳️ {v.pregunta}</span>
                  <span className="jugador-meta">{vencida ? "Plazo cumplido: ciérrala" : v.votos === v.votantes ? `Han votado todos · ${quedan(v.cierra_at)}` : `Votación · ${quedan(v.cierra_at)}`}</span>
                </span>
              </Link>
            );
          })}

          <h2 className="reglas-campo-titulo">Fichas</h2>
          <div className="lista">
            {deCampana?.filter((j) => j.activo && !j.pnj).map(tarjeta)}
          </div>

          {/* Las fichas de PNJ: fuera de la lista de jugadores, tras su botón. */}
          {pnjs.length > 0 && (
            <>
              <button type="button" className={`pagina contador boton-pnjs ${verPnjs ? "abierto" : ""}`} aria-expanded={verPnjs} onClick={() => setVerPnjs((v) => !v)}>
                <span className="contador-num">🎭</span>
                <span>
                  <span className="jugador-nombre">PNJs</span>
                  <span className="jugador-meta">{pnjs.length} {pnjs.length === 1 ? "ficha" : "fichas"} · {verPnjs ? "toca para plegar" : "toca para verlas"}</span>
                </span>
              </button>
              {verPnjs && <div className="lista">{pnjs.map(tarjeta)}</div>}
            </>
          )}

          {/* El resto, en baldosas: se entra cuando hace falta. */}
          <h2 className="reglas-campo-titulo">La campaña</h2>
          <nav className="despacho-rejilla" aria-label="La campaña">
            {nVencidos === 0 && <Baldosa to="/master/ritmo" icono="⏳" nombre="Ritmo" meta={metaRitmo} />}
            {!tl?.periodo && <Baldosa to="/master/tiempo" icono="🕯️" nombre="Tiempo libre" meta="Entre misiones" />}
            <Baldosa to="/master/gente" icono="👥" nombre="Quién es quién"
              meta={[nConocidos ? `${nConocidos} ${nConocidos === 1 ? "personaje" : "personajes"}` : "Los PNJ del grupo", notasRecientes ? `${notasRecientes} ${notasRecientes === 1 ? "nota nueva" : "notas nuevas"}` : ""].filter(Boolean).join(" · ")} />
            <Baldosa to="/master/tablon" icono="✦" nombre="Tablón" meta="Misiones de la Hermandad" />
            <Baldosa to="/master/codex" icono="📜" nombre="Codex HDA" meta="Libros, cartas y mapas" />
            <Baldosa to="/master/reglas" icono="⚖" nombre="Reglas" meta="Lo que leen los jugadores" />
          </nav>

          <Link to="/master/ajustes" className="pagina contador ajustes-enlace">
            <span className="contador-num">⚙</span>
            <span>
              <span className="jugador-nombre">Configuración</span>
              <span className="jugador-meta">Canales, Discord y Foundry · añadir jugadores · de baja{nDeBaja ? ` (${nDeBaja})` : ""}</span>
            </span>
          </Link>
        </>
      )}
    </main>
  );
}

type Destino = "/master/ritmo" | "/master/tiempo" | "/master/gente" | "/master/tablon" | "/master/codex" | "/master/reglas";
function Baldosa({ to, icono, nombre, meta }: { to: Destino; icono: string; nombre: string; meta: string }) {
  return (
    <Link to={to} className="pagina baldosa">
      <span className="baldosa-cabeza"><span aria-hidden="true">{icono}</span> {nombre}</span>
      <span className="jugador-meta">{meta}</span>
    </Link>
  );
}
