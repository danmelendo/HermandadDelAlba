import { useEffect, useSyncExternalStore } from "react";
import type { IdEscena } from "./escenas";

/* Fondo pedido por la pantalla que se está viendo (la crónica pide el de su
   canal). Sin petición, Fondo.tsx elige por la ruta. */
let pedido: IdEscena | null = null;
const oyentes = new Set<() => void>();

function poner(id: IdEscena | null) {
  if (id === pedido) return;
  pedido = id;
  oyentes.forEach((f) => f());
}

export function useFondoPedido(): IdEscena | null {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => pedido,
  );
}

/** Mientras la pantalla esté montada, este es el fondo. */
export function usePedirFondo(id: IdEscena | null | undefined) {
  useEffect(() => {
    poner(id ?? null);
    return () => poner(null);
  }, [id]);
}
