/* Ilustraciones de la sede (src/assets/escenas, WebP a 640 y 1280 px de ancho).
   Los canales eligen la suya en `canales.escena`; la portada y el tablón usan
   una fija. Para añadir otra: los dos WebP, una entrada aquí y el valor en el
   CHECK de canales.escena (migración). */
import sala640 from "../assets/escenas/sala-640.webp";
import sala1280 from "../assets/escenas/sala-1280.webp";
import mercado640 from "../assets/escenas/mercado-640.webp";
import mercado1280 from "../assets/escenas/mercado-1280.webp";
import entrenamiento640 from "../assets/escenas/entrenamiento-640.webp";
import entrenamiento1280 from "../assets/escenas/entrenamiento-1280.webp";

export type IdEscena = "sala" | "mercado" | "entrenamiento";
export type Escena = { id: IdEscena; nombre: string; alt: string; p640: string; p1280: string };

export const ESCENAS: Record<IdEscena, Escena> = {
  sala: {
    id: "sala",
    nombre: "Sala común",
    alt: "La sala común de la Hermandad: mesas llenas, estandartes con el sol y un tablón de avisos.",
    p640: sala640,
    p1280: sala1280,
  },
  mercado: {
    id: "mercado",
    nombre: "Mercado",
    alt: "La calle del mercado al amanecer, ante la entrada de la sede de la Hermandad.",
    p640: mercado640,
    p1280: mercado1280,
  },
  entrenamiento: {
    id: "entrenamiento",
    nombre: "Sala de armas",
    alt: "La sala de entrenamiento: armeros, escudos y muñecos de práctica bajo los estandartes.",
    p640: entrenamiento640,
    p1280: entrenamiento1280,
  },
};

export const escena = (id: string | null | undefined): Escena | null => (id && id in ESCENAS ? ESCENAS[id as IdEscena] : null);
