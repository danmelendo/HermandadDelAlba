import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { conocidos, fichaPrincipal, fichaRevelada, listarJugadores, listarPreguntas, marcarVisto, misAvisos, misHilos, misRespuestas } from "../lib/api";
import { hiloNuevo } from "../lib/vistos";
import { gentePorVer } from "../lib/gente";
import { CapaTirada } from "../components/TiradaAnimada";
import { CAMPANA } from "../lib/campana";
import { guardarJugador } from "../lib/jugador";
import { nubeConfigurada } from "../lib/supabase";
import { Retrato } from "../components/Retrato";
import { VisorImagenes } from "../components/Imagenes";
import { AvisoInstalar } from "../components/AvisoInstalar";
import { InvitacionesLectura } from "../components/codex/Invitaciones";
import { AvisoTiempoLibre } from "../components/AvisoTiempoLibre";
import { AvisoVotacion } from "../components/Votacion";

/* Cuándo miró el jugador la crónica por última vez: para el punto rojo de
   "el máster te ha contestado". Por móvil, en localStorage. */
const claveVista = (id: string) => `hermandad:cronica-vista:${id}`;
export function marcarCronicaVista(id: string) {
  try { localStorage.setItem(claveVista(id), new Date().toISOString()); } catch { /* sin almacenamiento */ }
}
function cronicaVista(id: string): string {
  try { return localStorage.getItem(claveVista(id)) ?? ""; } catch { return ""; }
}

export function JugadorLayout() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId" });
  const navigate = useNavigate();
  const { pathname } = useLocation(); // re-render al cambiar de pestaña (recalcula el punto)

  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: nubeConfigurada });
  const ficha = useQuery({
    queryKey: ["ficha", jugadorId],
    queryFn: () => fichaRevelada(jugadorId),
    enabled: nubeConfigurada,
    refetchInterval: 60_000,
  });
  const avisos = useQuery({
    queryKey: ["avisos", jugadorId],
    queryFn: () => misAvisos(jugadorId),
    enabled: nubeConfigurada,
    refetchInterval: 30_000,
    staleTime: 0,
  });

  // Los hilos en los que participa: si en alguno hay algo de otro sin ver, punto en la Crónica.
  const hilos = useQuery({
    queryKey: ["mis-hilos", jugadorId],
    queryFn: () => misHilos(jugadorId),
    enabled: nubeConfigurada,
    refetchInterval: 30_000,
    staleTime: 0,
  });

  // Quién es quién: punto en «Gente» si hay alguien nuevo o una nota de otro sin ver.
  const gente = useQuery({ queryKey: ["conocidos", jugadorId], queryFn: () => conocidos(jugadorId), enabled: nubeConfigurada, refetchInterval: 120_000 });

  const yo = jugadores.data?.find((j) => j.id === jugadorId);

  // Que el máster sepa cuándo entró por última vez (al abrir y al volver a la app).
  useEffect(() => {
    if (!nubeConfigurada) return;
    const visto = () => { if (document.visibilityState === "visible") marcarVisto(jugadorId).catch(() => {}); };
    visto();
    document.addEventListener("visibilitychange", visto);
    return () => document.removeEventListener("visibilitychange", visto);
  }, [jugadorId]);

  /* Si la campaña tiene registro de ingreso (cuestionario), hasta acabarlo no hay nada más. */
  const preguntas = useQuery({ queryKey: ["preguntas", CAMPANA], queryFn: () => listarPreguntas(CAMPANA), enabled: nubeConfigurada });
  const respuestas = useQuery({ queryKey: ["respuestas", jugadorId], queryFn: () => misRespuestas(jugadorId), enabled: nubeConfigurada });
  const sabido = !nubeConfigurada || (preguntas.isSuccess && respuestas.isSuccess);
  const completo = !nubeConfigurada || (sabido && preguntas.data!.every((p) => respuestas.data!.some((r) => r.pregunta_id === p.id)));
  const enCuestionario = pathname.endsWith("/registro");
  // Solo dentro de /j/<id>: al pulsar "Cambiar" la ruta pasa a "/" un instante antes de desmontar esto.
  const dentro = pathname.startsWith(`/j/${jugadorId}`);
  useEffect(() => {
    if (dentro && sabido && !completo && !enCuestionario) navigate({ to: "/j/$jugadorId/registro", params: { jugadorId }, replace: true });
  }, [dentro, sabido, completo, enCuestionario, jugadorId, navigate]);

  // Ficha que ya no está activa: si el máster ha hecho principal otra de la misma
  // persona, a esa; si está de baja (o es de otra campaña), a la portada a elegir otra vez.
  const desconocido = jugadores.isSuccess && !yo;
  useEffect(() => {
    if (!desconocido || !dentro) return;
    let vivo = true;
    fichaPrincipal(jugadorId)
      .catch(() => null)
      .then((otra) => {
        if (!vivo) return;
        const sigue = otra && jugadores.data?.some((j) => j.id === otra) ? otra : null;
        guardarJugador(sigue);
        if (sigue) navigate({ to: "/j/$jugadorId", params: { jugadorId: sigue }, replace: true });
        else navigate({ to: "/", replace: true });
      });
    return () => { vivo = false; };
  }, [desconocido, dentro, jugadorId, jugadores.data, navigate]);

  const nombre = typeof ficha.data?.nombre === "string" && ficha.data.nombre ? ficha.data.nombre : null;
  const enCronica = pathname.endsWith("/cronica");
  // Punto: te piden una tirada (hasta que la tires), hay algo nuevo de otro en uno de tus hilos
  // (hasta que lo abras) o el máster te ha cerrado algo desde la última vez.
  const porTirar = avisos.data?.tiradas ?? 0;
  const novedad = (hilos.data ?? []).some((h) => hiloNuevo(jugadorId, h));
  const contestado = porTirar > 0 || novedad || (!enCronica && !!avisos.data?.resuelta_at && avisos.data.resuelta_at > cronicaVista(jugadorId));

  const pestanas = [
    { to: "/j/$jugadorId", nombre: "Ficha", exacta: true },
    { to: "/j/$jugadorId/equipo", nombre: "Equipo" },
    { to: "/j/$jugadorId/cronica", nombre: "Crónica", punto: contestado },
    { to: "/j/$jugadorId/tablon", nombre: "Tablón" },
    { to: "/j/$jugadorId/gente", nombre: "Gente", punto: !pathname.endsWith("/gente") && gentePorVer(jugadorId, gente.data ?? []) },
    { to: "/j/$jugadorId/diario", nombre: "Diario" },
    { to: "/j/$jugadorId/registro", nombre: "Registro" },
  ] as const;
  const hayCuestionario = !!preguntas.data?.length;

  return (
    <main className="pantalla">
      <CapaTirada />
      <header className="cabecera fila">
        <div className="quien-soy">
          {completo && <Retrato jugadorId={jugadorId} editable />}
          <div>
            <p className="sub">{yo?.nombre ?? "…"}</p>
            <h1 className={nombre ? "" : "desconocido"}>{nombre ?? "Sin nombre todavía"}</h1>
          </div>
        </div>
        <div className="cabecera-botones">
          {/* Las reglas, de momento aquí arriba (sin ocupar una pestaña). */}
          {completo && <Link to="/j/$jugadorId/reglas" params={{ jugadorId }} className="boton chico claro" activeProps={{ className: "activa" }}>📜 Reglas</Link>}
          <button
            className="boton chico claro"
            onClick={() => {
              guardarJugador(null);
              navigate({ to: "/" });
            }}
          >
            Cambiar
          </button>
        </div>
      </header>

      {!sabido && <p className="tenue-claro">Cargando…</p>}
      {sabido && !completo && enCuestionario && <Outlet />}

      {completo && (
        <>
          <nav className="pestanas" aria-label="Secciones">
            {pestanas.filter((p) => hayCuestionario || !p.to.endsWith("/registro")).map((p) => (
              <Link
                key={p.to}
                to={p.to}
                params={{ jugadorId }}
                className="pestana"
                activeProps={{ className: "activa" }}
                activeOptions={{ exact: "exacta" in p && p.exacta }}
              >
                {p.nombre}
                {"punto" in p && p.punto && <span className="punto" aria-label={p.to.endsWith("/gente") ? "novedades en Quién es quién" : porTirar ? "el máster te pide una tirada" : "respuesta nueva"} />}
              </Link>
            ))}
          </nav>
          <AvisoInstalar />
          <InvitacionesLectura jugadorId={jugadorId} />
          <AvisoTiempoLibre jugadorId={jugadorId} />
          <AvisoVotacion jugadorId={jugadorId} />
          <VisorImagenes.Provider value={jugadorId}>
            <Outlet />
          </VisorImagenes.Provider>
        </>
      )}
    </main>
  );
}
