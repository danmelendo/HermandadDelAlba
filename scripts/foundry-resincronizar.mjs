#!/usr/bin/env node
/* Vuelve a traer de Foundry las fichas de los personajes vinculados y las guarda
   en la app, con el conversor de la app (src/lib/foundry/pf1.ts) de ahora mismo.

     npm run foundry:resincronizar             lee, convierte y guarda
     npm run foundry:resincronizar -- --prueba solo enseña lo que guardaría

   Sirve cuando cambia el conversor (rasgos raciales, textos enteros…) y no se
   quiere esperar a que el máster actualice el módulo en Foundry, o para arreglar
   fichas que subió un módulo viejo.

   Cómo lo hace:
     1. Entra en Foundry con Chrome sin ventana, como FOUNDRY_USUARIO (un usuario
        jugador basta; con FOUNDRY_CLAVE si tiene contraseña).
     2. Espera a que Babele traduzca los compendios: si no, los nombres de los
        enlaces («Espada ropera») salen en inglés («Rapier»).
     3. Mete en la página el mismo fuente() del módulo y el conversor, y convierte
        cada actor vinculado (foundry_actores.jugador_id).
     4. Guarda cada ficha con fusionar_ficha_foundry(), igual que foundry_subir:
        lo que no viene de Foundry se queda como está.
   No toca el oro ni el equipo (eso lo sigue haciendo el módulo).

   .env: SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, FOUNDRY_URL
         (http://servidor:30000), FOUNDRY_USUARIO (por defecto Codex),
         FOUNDRY_CLAVE (opcional), CHROME (ruta de Chrome, si no es la normal). */
import { build } from "esbuild";
import puppeteer from "puppeteer-core";

const {
  SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref,
  FOUNDRY_URL, FOUNDRY_USUARIO = "Codex", FOUNDRY_CLAVE = "",
  CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe",
} = process.env;
if (!token || !ref) throw new Error("Faltan SUPABASE_ACCESS_TOKEN o SUPABASE_PROJECT_REF en .env");
if (!FOUNDRY_URL) throw new Error("Falta FOUNDRY_URL en .env (p. ej. http://servidor:30000)");
const prueba = process.argv.includes("--prueba");

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`SQL: HTTP ${res.status}: ${txt}`);
  return JSON.parse(txt);
}

/** Literal SQL a prueba de comillas: $marca$…$marca$ con una marca que no aparece en el texto. */
function literal(texto) {
  let marca;
  do marca = `j${Math.random().toString(36).slice(2, 8)}`; while (texto.includes(`$${marca}$`));
  return `$${marca}$${texto}$${marca}$`;
}

// 1. A quién hay que traer: los actores vinculados del Foundry principal (el de FOUNDRY_URL),
//    también los de fichas guardadas (no principales), que siguen al día con su Foundry.
const vinculos = await sql(`
  select a.actor_id, a.jugador_id, a.nombre
  from public.foundry_actores a
  join public.foundry_claves c on c.id = a.conexion_id and c.principal
  join public.jugadores j on j.id = a.jugador_id
  where j.activo or exists (select 1 from public.jugadores o where o.campana_id = j.campana_id and o.persona = j.persona and o.activo)
  order by a.nombre`);
if (!vinculos.length) {
  console.log("No hay actores de Foundry vinculados a jugadores.");
  process.exit(0);
}

// 2. fuente() del módulo + el conversor de la app, en un solo script para la página.
const paquete = await build({
  stdin: {
    contents: `export { fuente } from "./foundry/src/fuente.ts"; export { conPgOcultos } from "./foundry/src/pg.ts"; export { convertirPf1 } from "./src/lib/foundry/pf1.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true, format: "iife", globalName: "__hdaResincronizar", platform: "browser", target: "es2020", write: false, logLevel: "warning",
});
const codigo = paquete.outputFiles[0].text;

// 3. Foundry.
const navegador = await puppeteer.launch({ executablePath: CHROME, headless: true });
let fichas;
try {
  const p = await navegador.newPage();
  await p.goto(`${FOUNDRY_URL.replace(/\/$/, "")}/join`, { waitUntil: "networkidle2", timeout: 90_000 });
  // En v13 el formulario de entrada lo pinta la página después de cargar: hay que esperarlo.
  await p.waitForSelector("select[name=userid]", { timeout: 60_000 }).catch(() => {
    throw new Error("No sale la pantalla de entrada de Foundry (¿está el mundo abierto?)");
  });
  const id = await p.$$eval("select[name=userid] option", (os, u) => os.find((o) => o.textContent.trim() === u)?.value, FOUNDRY_USUARIO);
  if (!id) throw new Error(`No hay ningún usuario «${FOUNDRY_USUARIO}» en Foundry (¿está el mundo abierto?)`);
  await p.select("select[name=userid]", id);
  if (FOUNDRY_CLAVE && (await p.$("input[name=password]"))) await p.type("input[name=password]", FOUNDRY_CLAVE);
  // Entrar: v12 tiene button[name=join]; en v13, el botón de enviar de su formulario.
  await Promise.all([
    p.waitForNavigation({ timeout: 120_000 }).catch(() => null),
    p.$eval("select[name=userid]", (s) => {
      const boton = s.form?.querySelector("button[name=join], button[type=submit]");
      if (boton) boton.click();
      else s.form?.requestSubmit();
    }),
  ]);
  await p.waitForFunction(() => window.game?.ready, { timeout: 180_000 });
  // Babele: que acabe de traducir los compendios (si está activo).
  const babele = await p.waitForFunction(
    () => !game.modules.get("babele")?.active || game.babele?.initialized === true,
    { timeout: 90_000 },
  ).then(() => true, () => false);
  if (!babele) console.warn("⚠ Babele no ha terminado de cargar: algunos nombres pueden salir en inglés.");
  await new Promise((r) => setTimeout(r, 3000));
  await p.addScriptTag({ content: codigo });
  fichas = await p.evaluate((vs) => vs.map((v) => {
    const actor = game.actors.get(v.actor_id);
    if (!actor) return { ...v, error: "no está en Foundry" };
    const h = window.__hdaResincronizar;
    const c = h.convertirPf1(h.fuente(actor));
    // Como el módulo: con «PF1 PG ocultos», los PG marcados y la estimación de Health Estimate.
    return { ...v, nombre: actor.name, ficha: h.conPgOcultos(c.ficha, actor), avisos: c.avisos };
  }), vinculos);
} finally {
  await navegador.close();
}

// 4. Resumen y guardado.
const cuenta = (o) => (o && typeof o === "object" ? Object.keys(o).length : 0);
const cortados = (f) => ["raciales", "rasgos", "dotes", "conjuros"]
  .flatMap((l) => Object.values(f[l] ?? {})).filter((i) => typeof i?.texto === "string" && i.texto.endsWith("…")).length;
const sentencias = [];
for (const x of fichas) {
  if (x.error) {
    console.log(`✗ ${x.nombre} (${x.jugador_id}): ${x.error}`);
    continue;
  }
  const f = x.ficha;
  console.log(`✓ ${x.nombre} (${x.jugador_id}): ${cuenta(f.raciales)} raciales · ${cuenta(f.rasgos)} rasgos · ${cuenta(f.dotes)} dotes · ${cuenta(f.conjuros)} conjuros${cortados(f) ? ` · ⚠ ${cortados(f)} textos cortados` : ""}`);
  for (const a of x.avisos ?? []) console.log(`    · ${a}`);
  sentencias.push(`update public.fichas set datos = public.fusionar_ficha_foundry(datos, ${literal(JSON.stringify(f))}::jsonb), foundry_at = now(), updated_at = now() where jugador_id = ${literal(x.jugador_id)};`);
}
if (prueba) {
  console.log(`\n(prueba: no se ha guardado nada; ${sentencias.length} fichas listas)`);
} else if (sentencias.length) {
  await sql(`begin; ${sentencias.join("\n")} commit;`);
  console.log(`\nGuardadas ${sentencias.length} fichas.`);
}
