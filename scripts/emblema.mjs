#!/usr/bin/env node
/* Dibuja el escudo de la Hermandad en public/emblema.svg: el sol dorado de rayos
   ondulados sobre azul noche, como en los estandartes de las ilustraciones.
   Es la única fuente del escudo: la app lo usa como imagen (Emblema.tsx), es el
   favicon, y de él salen los iconos de public/pwa (ver CLAUDE.md).

     node scripts/emblema.mjs */
import { writeFileSync } from "node:fs";

const CX = 50, CY = 54;
const f = (n) => n.toFixed(2);
const punto = (r, gradosDesdeArriba) => {
  const a = ((gradosDesdeArriba - 90) * Math.PI) / 180;
  return `${f(CX + Math.cos(a) * r)} ${f(CY + Math.sin(a) * r)}`;
};

// 16 rayos: los largos, llamas que se curvan; los cortos, rectos.
const rayos = [];
for (let i = 0; i < 16; i++) {
  const g = i * 22.5;
  if (i % 2 === 0) {
    rayos.push(`M${punto(14, g - 6.5)} Q${punto(25, g - 12)} ${punto(35, g + 2)} Q${punto(24, g + 3)} ${punto(14, g + 6.5)}Z`);
  } else {
    rayos.push(`M${punto(14, g - 4)} L${punto(25, g)} L${punto(14, g + 4)}Z`);
  }
}

const escudo = "M50 5 L91 17 V52 C91 79 72 97 50 107 C28 97 9 79 9 52 V17 Z";
const interior = "M50 11 L85 21 V52 C85 75 69 91 50 100 C31 91 15 75 15 52 V21 Z";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 112">
<defs>
<linearGradient id="campo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#363d7e"/><stop offset="1" stop-color="#191c44"/></linearGradient>
<radialGradient id="oro" cx="0.4" cy="0.35" r="0.75"><stop offset="0" stop-color="#ffe7a3"/><stop offset="0.55" stop-color="#e7b04e"/><stop offset="1" stop-color="#b57a24"/></radialGradient>
<radialGradient id="luz" cx="0.5" cy="0.48" r="0.5"><stop offset="0" stop-color="#ffd98a" stop-opacity="0.35"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
<clipPath id="e"><path d="${escudo}"/></clipPath>
</defs>
<g clip-path="url(#e)">
<rect width="100" height="112" fill="url(#campo)"/>
<circle cx="${CX}" cy="${CY}" r="44" fill="url(#luz)"/>
<path d="${rayos.join(" ")}" fill="url(#oro)" stroke="#8a5a17" stroke-width="0.6" stroke-linejoin="round"/>
<circle cx="${CX}" cy="${CY}" r="13" fill="url(#oro)" stroke="#8a5a17" stroke-width="0.8"/>
<circle cx="${CX}" cy="${CY}" r="9.5" fill="none" stroke="#fff1c2" stroke-opacity="0.45" stroke-width="0.8"/>
</g>
<path d="${escudo}" fill="none" stroke="#d4a24c" stroke-width="3.5" stroke-linejoin="round"/>
<path d="${interior}" fill="none" stroke="#d4a24c" stroke-opacity="0.45" stroke-width="1"/>
</svg>
`;
writeFileSync(new URL("../public/emblema.svg", import.meta.url), svg);
console.log("public/emblema.svg");
