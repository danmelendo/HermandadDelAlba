#!/usr/bin/env node
/* Sube el compendio de reglas (reglas/*.md) a la tabla `reglas` de la Hermandad.

     node --env-file=.env scripts/reglas-subir.mjs

   Cada fichero es un apartado, con cabecera:
     ---
     clave: tiradas-basicas      (estable: así se reconoce al volver a subirlo)
     titulo: Tiradas, críticos y naturales
     categoria: Lo básico
     orden: 110
     visible: true               (solo al crearlo: después manda el ojo del máster)
     ---
     Texto con el formato de Discord.

   Crea los nuevos y actualiza título, texto, categoría y orden de los que ya
   están. No toca los apartados que el máster escribe a mano (sin clave). */
import fs from "node:fs";
import path from "node:path";

const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env;
if (!token || !ref) throw new Error("Faltan SUPABASE_ACCESS_TOKEN o SUPABASE_PROJECT_REF en .env");
const CAMPANA = "hermandad-del-alba";
const DIR = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..", "reglas");

function leer(f) {
  const s = fs.readFileSync(path.join(DIR, f), "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const m = s.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${f}: falta la cabecera ---`);
  const cab = Object.fromEntries(m[1].split("\n").filter((l) => l.includes(":")).map((l) => {
    const i = l.indexOf(":");
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  }));
  for (const k of ["clave", "titulo", "categoria", "orden"]) if (!cab[k]) throw new Error(`${f}: falta «${k}»`);
  if (!/^[a-z0-9-]{1,80}$/.test(cab.clave)) throw new Error(`${f}: clave no válida`);
  const texto = m[2].trim();
  if (texto.length > 20000) throw new Error(`${f}: el texto pasa de 20000 caracteres (${texto.length})`);
  return { clave: cab.clave, titulo: cab.titulo, categoria: cab.categoria, orden: Number(cab.orden) || 0, visible: cab.visible !== "false", texto };
}

const lit = (t) => {
  let tag = "r";
  while (t.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${t}$${tag}$`;
};

const ficheros = fs.readdirSync(DIR).filter((f) => f.endsWith(".md") && !/^[A-Z]/.test(f)).sort();
const apartados = ficheros.map(leer);
const claves = new Set();
for (const a of apartados) {
  if (claves.has(a.clave)) throw new Error(`Clave repetida: ${a.clave}`);
  claves.add(a.clave);
}

const query = apartados.map((a) => `
insert into public.reglas (campana_id, clave, titulo, texto, categoria, orden, visible)
values ('${CAMPANA}', '${a.clave}', ${lit(a.titulo)}, ${lit(a.texto)}, ${lit(a.categoria)}, ${a.orden}, ${a.visible})
on conflict (campana_id, clave) where clave is not null do update
  set titulo = excluded.titulo, texto = excluded.texto, categoria = excluded.categoria, orden = excluded.orden
  where (reglas.titulo, reglas.texto, reglas.categoria, reglas.orden) is distinct from (excluded.titulo, excluded.texto, excluded.categoria, excluded.orden);`).join("\n");

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query }),
});
if (!res.ok) {
  console.error(`HTTP ${res.status}: ${await res.text()}`);
  process.exit(1);
}
console.log(`${apartados.length} apartados del compendio subidos (${[...new Set(apartados.map((a) => a.categoria))].join(", ")}).`);
