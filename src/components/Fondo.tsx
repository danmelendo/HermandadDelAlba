import { useLocation } from "@tanstack/react-router";
import { ESCENAS, type IdEscena } from "../lib/escenas";
import { useFondoPedido } from "../lib/fondo";

/** Por ruta, si la pantalla no pide otro: la sala común en general, el
    mercado detrás del equipo y la sala de armas detrás de la ficha. */
function porRuta(ruta: string): IdEscena {
  if (/^\/j\/[^/]+\/equipo/.test(ruta)) return "mercado";
  if (/^\/j\/[^/]+\/?$/.test(ruta)) return "entrenamiento";
  return "sala";
}

/** La ilustración de la sede a pantalla completa, fija detrás de todo y
    oscurecida para que se lea lo de encima. Cambia con un fundido. */
export function Fondo() {
  const { pathname } = useLocation();
  const pedido = useFondoPedido();
  const e = ESCENAS[pedido ?? porRuta(pathname)];
  return (
    <div className="fondo" aria-hidden="true">
      <div key={e.id} className="fondo-imagen" style={{ backgroundImage: `url(${e.src})`, backgroundPosition: e.foco }} />
    </div>
  );
}
