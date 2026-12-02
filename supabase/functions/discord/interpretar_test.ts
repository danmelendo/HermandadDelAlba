import { interpretar } from "./interpretar.ts";
const casos = [
  "Hola a todos, ¿qué tal?",
  "accion: me escondo tras la barra",
  "Acción: me escondo tras la barra #master",
  "prueba: Sigilo, saco 17 al esconderme",
  "comercio: compro una cuerda de 50 pies",
  "Pensamiento: no me fío de él",
  "[trueque]: te cambio la daga",
  "Nota: esto no es un tipo",
  "artesania: hago flechas, tirada 22",
];
for (const c of casos) console.log(JSON.stringify(c), "→", JSON.stringify(interpretar(c)));
