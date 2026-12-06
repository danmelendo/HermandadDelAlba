import { createHashHistory, createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet } from "@tanstack/react-router";
import { Inicio } from "./views/Inicio";
import { Instalar } from "./views/Instalar";
import { JugadorLayout } from "./views/Jugador";
import { Ficha } from "./views/Ficha";
import { Petate } from "./views/Petate";
import { Cronica } from "./views/Cronica";
import { HiloJugador } from "./views/HiloJugador";
import { Tablon } from "./views/Tablon";
import { Cuestionario } from "./views/Cuestionario";
import { Diario } from "./views/Diario";
import { Master } from "./views/Master";
import { MasterJugador } from "./views/MasterJugador";
import { MasterCronica } from "./views/MasterCronica";
import { MasterHilo } from "./views/MasterHilo";
import { MasterTablon } from "./views/MasterTablon";
import { MasterConexiones } from "./views/MasterConexiones";
import { nubeConfigurada } from "./lib/supabase";
import { Fondo } from "./components/Fondo";
import { Musica } from "./components/Musica";

function Layout() {
  return (
    <div className="shell">
      <Fondo />
      <Musica />
      {!nubeConfigurada && (
        <p className="aviso">Sin conexión configurada: falta el <code>.env</code> con Supabase.</p>
      )}
      <Outlet />
    </div>
  );
}

const raiz = createRootRoute({ component: Layout });

// Jugador: cabecera y pestañas comunes (JugadorLayout) y cada sección dentro.
const jugador = createRoute({ getParentRoute: () => raiz, path: "/j/$jugadorId", component: JugadorLayout });
const deJugador = [
  createRoute({ getParentRoute: () => jugador, path: "/", component: Ficha }),
  createRoute({ getParentRoute: () => jugador, path: "equipo", component: Petate }),
  createRoute({ getParentRoute: () => jugador, path: "cronica", component: Cronica }),
  // El hilo cuelga de cronica/: así la pestaña Crónica sigue marcada.
  createRoute({ getParentRoute: () => jugador, path: "cronica/$hiloId", component: HiloJugador }),
  createRoute({ getParentRoute: () => jugador, path: "tablon", component: Tablon }),
  createRoute({ getParentRoute: () => jugador, path: "diario", component: Diario }),
  createRoute({ getParentRoute: () => jugador, path: "registro", component: Cuestionario }),
  createRoute({ getParentRoute: () => jugador, path: "gente", component: lazyRouteComponent(() => import("./views/Gente"), "Gente") }),
  createRoute({ getParentRoute: () => jugador, path: "tiempo", component: lazyRouteComponent(() => import("./views/TiempoLibre"), "TiempoLibre") }),
  createRoute({ getParentRoute: () => jugador, path: "reglas", component: lazyRouteComponent(() => import("./views/Reglas"), "Reglas") }),
  createRoute({ getParentRoute: () => jugador, path: "reglas/$reglaId", component: lazyRouteComponent(() => import("./views/Reglas"), "Reglas") }),
  // El Codex (lector, Font Awesome) solo se descarga al abrir un documento.
  createRoute({ getParentRoute: () => jugador, path: "codex/$docId", component: lazyRouteComponent(() => import("./views/CodexJugador"), "CodexJugador") }),
  createRoute({ getParentRoute: () => jugador, path: "lectura/$lecturaId", component: lazyRouteComponent(() => import("./views/CodexJugador"), "LecturaJugador") }),
];

const rutas = [
  createRoute({ getParentRoute: () => raiz, path: "/", component: Inicio }),
  createRoute({ getParentRoute: () => raiz, path: "/instalar", component: Instalar }),
  jugador.addChildren(deJugador),
  createRoute({ getParentRoute: () => raiz, path: "/master", component: Master }),
  // Estáticas: ganan a /master/$jugadorId.
  createRoute({ getParentRoute: () => raiz, path: "/master/cronica", component: MasterCronica }),
  createRoute({ getParentRoute: () => raiz, path: "/master/cronica/$hiloId", component: MasterHilo }),
  // ?ver=informes: entra en los informes de misión (desde el aviso y la tarjeta del despacho).
  createRoute({ getParentRoute: () => raiz, path: "/master/tablon", component: MasterTablon, validateSearch: (s: Record<string, unknown>): { ver?: "informes" } => (s.ver === "informes" ? { ver: "informes" } : {}) }),
  createRoute({ getParentRoute: () => raiz, path: "/master/conexiones", component: MasterConexiones }),
  createRoute({ getParentRoute: () => raiz, path: "/master/ritmo", component: lazyRouteComponent(() => import("./views/MasterRitmo"), "MasterRitmo") }),
  createRoute({ getParentRoute: () => raiz, path: "/master/gente", component: lazyRouteComponent(() => import("./views/MasterGente"), "MasterGente") }),
  createRoute({ getParentRoute: () => raiz, path: "/master/tiempo", component: lazyRouteComponent(() => import("./views/MasterTiempo"), "MasterTiempo") }),
  createRoute({ getParentRoute: () => raiz, path: "/master/ajustes", component: lazyRouteComponent(() => import("./views/MasterAjustes"), "MasterAjustes") }),
  createRoute({ getParentRoute: () => raiz, path: "/master/reglas", component: lazyRouteComponent(() => import("./views/Reglas"), "MasterReglas") }),
  createRoute({ getParentRoute: () => raiz, path: "/master/codex", component: lazyRouteComponent(() => import("./views/MasterCodex"), "MasterCodex") }),
  createRoute({ getParentRoute: () => raiz, path: "/master/codex/$docId", component: lazyRouteComponent(() => import("./views/MasterCodex"), "MasterCodexLector") }),
  createRoute({ getParentRoute: () => raiz, path: "/master/$jugadorId", component: MasterJugador }),
];

/* Hash (#/ruta): funciona igual en GitHub Pages (/HermandadDelAlba/) sin reescrituras del servidor. */
export const router = createRouter({
  routeTree: raiz.addChildren(rutas),
  history: createHashHistory(),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
