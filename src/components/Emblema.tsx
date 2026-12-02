/** Escudo de la Hermandad: el sol dorado sobre azul noche de sus estandartes.
    El dibujo es public/emblema.svg (lo genera scripts/emblema.mjs); aquí solo se enseña. */
export function Emblema({ tam = 64, className = "" }: { tam?: number; className?: string }) {
  return (
    <img
      className={`emblema ${className}`}
      src="./emblema.svg"
      width={tam}
      height={Math.round(tam * 1.12)}
      alt="Escudo de la Hermandad del Alba"
    />
  );
}
