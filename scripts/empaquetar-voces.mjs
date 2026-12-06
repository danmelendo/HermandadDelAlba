#!/usr/bin/env node
/* Copia el manifiesto del módulo de voces junto al script compilado:
     dist/foundry/hermandad-voces/module.json  (va dentro del zip)
     dist/foundry/hermandad-voces.json         (el manifiesto que se instala por URL)
   Los zips (el módulo y el paquete del bot) los hace el workflow con `zip`. */
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("dist/foundry/hermandad-voces", { recursive: true });
copyFileSync("foundry/voces/module.json", "dist/foundry/hermandad-voces/module.json");
copyFileSync("foundry/voces/module.json", "dist/foundry/hermandad-voces.json");
console.log("Módulo de voces listo en dist/foundry/");
