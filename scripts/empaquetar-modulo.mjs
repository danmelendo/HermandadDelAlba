#!/usr/bin/env node
/* Copia el manifiesto del módulo de Foundry junto al script compilado:
     dist/foundry/hermandad-sync/module.json  (va dentro del zip)
     dist/foundry/module.json                 (el manifiesto que se instala por URL)
   El zip (dist/foundry/hermandad-sync.zip) lo hace el workflow con `zip`. */
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("dist/foundry/hermandad-sync", { recursive: true });
copyFileSync("foundry/module.json", "dist/foundry/hermandad-sync/module.json");
copyFileSync("foundry/module.json", "dist/foundry/module.json");
console.log("Módulo de Foundry listo en dist/foundry/");
