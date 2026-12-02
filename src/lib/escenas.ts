/* Fondos de la app: las ilustraciones de la sede, a pantalla completa detrás
   de todo (components/Fondo.tsx). WebP a su tamaño original (1672 × 941).
   `foco`: qué parte se ve cuando la pantalla es estrecha (en un móvil en
   vertical solo cabe una franja): background-position.
   Para añadir otra: el WebP, una entrada aquí y el valor en el CHECK de
   canales.escena (migración). */
import sala from "../assets/escenas/sala.webp";
import mercado from "../assets/escenas/mercado.webp";
import entrenamiento from "../assets/escenas/entrenamiento.webp";

export type IdEscena = "sala" | "mercado" | "entrenamiento";
export type Escena = { id: IdEscena; nombre: string; src: string; foco: string };

export const ESCENAS: Record<IdEscena, Escena> = {
  sala: { id: "sala", nombre: "Sala común", src: sala, foco: "48% 40%" },
  mercado: { id: "mercado", nombre: "Mercado", src: mercado, foco: "64% 45%" },
  entrenamiento: { id: "entrenamiento", nombre: "Sala de armas", src: entrenamiento, foco: "56% 40%" },
};

export const escena = (id: string | null | undefined): Escena | null => (id && id in ESCENAS ? ESCENAS[id as IdEscena] : null);
