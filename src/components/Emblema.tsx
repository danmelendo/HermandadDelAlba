import { useId } from "react";

/** Escudo de la Hermandad: el sol del alba asomando sobre el horizonte.
    Es el mismo dibujo que public/emblema.svg (icono y favicon): si cambias uno, cambia el otro. */
export function Emblema({ tam = 64, className = "" }: { tam?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `${n}-${id}`;
  const rayos = [-160, -135, -112, -90, -68, -45, -20];
  return (
    <svg className={`emblema ${className}`} width={tam} height={tam * 1.12} viewBox="0 0 100 112" role="img" aria-label="Escudo de la Hermandad del Alba">
      <defs>
        <linearGradient id={u("cielo")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d2a44" />
          <stop offset="0.38" stopColor="#4a3550" />
          <stop offset="0.58" stopColor="#c0644a" />
          <stop offset="0.62" stopColor="#efa04e" />
        </linearGradient>
        <radialGradient id={u("sol")} cx="0.5" cy="1" r="1">
          <stop offset="0" stopColor="#fff1c2" />
          <stop offset="0.6" stopColor="#ffc967" />
          <stop offset="1" stopColor="#f0953d" />
        </radialGradient>
        <clipPath id={u("escudo")}>
          <path d="M50 5 L91 17 V52 C91 79 72 97 50 107 C28 97 9 79 9 52 V17 Z" />
        </clipPath>
        <clipPath id={u("cielo-recorte")}>
          <rect x="0" y="0" width="100" height="66" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${u("escudo")})`}>
        <rect x="0" y="0" width="100" height="112" fill={`url(#${u("cielo")})`} />
        <g stroke="#ffcf7a" strokeWidth="3.2" strokeLinecap="round" opacity="0.9">
          {rayos.map((a) => {
            const r = (a * Math.PI) / 180;
            return <line key={a} x1={50 + Math.cos(r) * 22} y1={66 + Math.sin(r) * 22} x2={50 + Math.cos(r) * 33} y2={66 + Math.sin(r) * 33} />;
          })}
        </g>
        <circle cx="50" cy="66" r="16" fill={`url(#${u("sol")})`} clipPath={`url(#${u("cielo-recorte")})`} />
        {/* montes con un valle en medio, por donde sale el sol */}
        <path d="M0 58 L16 49 L30 58 L42 64 L50 66 L58 64 L70 58 L84 49 L100 58 V112 H0 Z" fill="#2b1d14" />
        <path d="M0 76 L24 70 L44 74 L50 73 L56 74 L76 70 L100 76 V112 H0 Z" fill="#1b120c" />
        {/* el camino hacia el alba */}
        <path d="M49.2 67 L50.8 67 L60 110 L40 110 Z" fill="#d4a24c" opacity="0.85" />
      </g>
      <path d="M50 5 L91 17 V52 C91 79 72 97 50 107 C28 97 9 79 9 52 V17 Z" fill="none" stroke="#d4a24c" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M50 11 L85 21 V52 C85 75 69 91 50 100 C31 91 15 75 15 52 V21 Z" fill="none" stroke="#d4a24c" strokeOpacity="0.35" strokeWidth="1" />
    </svg>
  );
}
