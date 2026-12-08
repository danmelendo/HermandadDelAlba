#!/usr/bin/env node
/* El módulo «PF1 PG ocultos» (foundry/pf1-hide-player-hp) va tal cual, sin compilar:
     dist/foundry/pf1-hide-player-hp/          (va dentro del zip)
     dist/foundry/pf1-hide-player-hp.json      (el manifiesto que se instala por URL)
   El zip (dist/foundry/pf1-hide-player-hp.zip) lo hace el workflow con `zip`. */
import { copyFileSync, cpSync, mkdirSync, readFileSync } from "node:fs";

const ORIGEN = "foundry/pf1-hide-player-hp";
const DESTINO = "dist/foundry/pf1-hide-player-hp";
const { id, version } = JSON.parse(readFileSync(`${ORIGEN}/module.json`, "utf8"));
if (id !== "pf1-hide-player-hp") throw new Error(`module.json: id inesperado «${id}»`);

mkdirSync("dist/foundry", { recursive: true });
cpSync(ORIGEN, DESTINO, { recursive: true });
copyFileSync(`${ORIGEN}/module.json`, "dist/foundry/pf1-hide-player-hp.json");
console.log(`PF1 PG ocultos ${version} listo en dist/foundry/`);
