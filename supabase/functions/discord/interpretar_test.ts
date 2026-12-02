import { interpretar } from "./interpretar.ts";
const casos = [
  "Hola a todos, ¿qué tal?",
  "accion: me escondo tras la barra #master",
  "prueba: Sigilo +2, me escondo tras la barra",
  "tirada: salvación de Reflejos −1",
  "prueba: Conocimiento arcano, ¿qué runa es esta?",
  "prueba: Conocimiento (religión) sobre el templo",
  "investigar: Diplomacia, pregunto en la taberna, tomo 10",
  "artesania: hago flechas, tomo 10",
  "comercio: compro una cuerda de 50 pies",
  "prueba: algo raro",
  "Pensamiento: sigilo, no me fío",
  "prueba: Iniciativa",
  "prueba: Fuerza para abrir la puerta, tomo 20",
  "prueba: Voluntad, tomo 10",
  "ataque: le lanzo un tajo +1",
  "ataque: a distancia, disparo al cuervo",
  "accion: le golpeo, daño 1d8+3",
  "tirada: 2d6 − 1",
  "Hola, ¿tiramos 1d20?",
  "accion: me lanzo al río 1d20",
];
for (const c of casos) { const r = interpretar(c); console.log(JSON.stringify(c).padEnd(62), "→", r.tipo, r.que, r.modo, r.extra, r.pideMaster ? "#master" : ""); }
