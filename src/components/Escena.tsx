import type { ReactNode } from "react";
import type { Escena } from "../lib/escenas";

/** Ilustración de cabecera, con un degradado que la funde con la madera del fondo.
    `foco`: qué parte de la imagen se ve al recortarla (object-position). */
export function CabeceraEscena({ e, foco = "50% 50%", alto = "normal", children }: {
  e: Escena;
  foco?: string;
  alto?: "normal" | "portada";
  children?: ReactNode;
}) {
  return (
    <figure className={`escena escena-${alto}`}>
      <img
        src={e.p640}
        srcSet={`${e.p640} 640w, ${e.p1280} 1280w`}
        sizes="(max-width: 480px) 100vw, 480px"
        alt={e.alt}
        style={{ objectPosition: foco }}
        decoding="async"
      />
      {children && <figcaption>{children}</figcaption>}
    </figure>
  );
}
