#!/usr/bin/env node
/* Carga en la app el catálogo de conjuros (tabla conjuros_catalogo) desde los
   compendios de Foundry: los de pf1 con la traducción de pf1e-es (Babele), con
   el nivel de cada clase. De ahí elige el jugador lo que prepara.

     npm run foundry:conjuros             lee los compendios y guarda
     npm run foundry:conjuros -- --prueba solo enseña lo que guardaría

   Cómo lo hace:
     1. Entra en Foundry con Chrome sin ventana, como FOUNDRY_USUARIO (un usuario
        jugador basta: los compendios del sistema se pueden leer). El mundo tiene
        que estar abierto.
     2. Espera a que Babele traduzca los compendios.
     3. Lee todos los conjuros de los compendios de objetos (pf1.spells y los de
        los módulos que los traigan; los del mundo no, que los leen los
        jugadores) y pasa su descripción a texto, con el mismo textoPlano() que
        las fichas, sin los metros que pone la traducción.
     4. Los guarda por su uuid (crea o actualiza; no borra los que ya no estén).

   .env: SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, FOUNDRY_URL, FOUNDRY_USUARIO
         (por defecto Codex), FOUNDRY_CLAVE (opcional), CHROME (opcional). */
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

// El textoPlano() de las fichas, para meterlo en la página.
const paquete = await build({
  stdin: { contents: `export { textoPlano } from "./src/lib/foundry/pf1.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, format: "iife", globalName: "__hdaConjuros", platform: "browser", target: "es2020", write: false, logLevel: "warning",
});

const navegador = await puppeteer.launch({ executablePath: CHROME, headless: true });
let leidos;
try {
  const p = await navegador.newPage();
  await p.goto(`${FOUNDRY_URL.replace(/\/$/, "")}/join`, { waitUntil: "networkidle2", timeout: 90_000 });
  await p.waitForSelector("select[name=userid]", { timeout: 60_000 }).catch(() => {
    throw new Error("No sale la pantalla de entrada de Foundry (¿está el mundo abierto?)");
  });
  const id = await p.$$eval("select[name=userid] option", (os, u) => os.find((o) => o.textContent.trim() === u)?.value, FOUNDRY_USUARIO);
  if (!id) throw new Error(`No hay ningún usuario «${FOUNDRY_USUARIO}» en Foundry`);
  await p.select("select[name=userid]", id);
  if (FOUNDRY_CLAVE && (await p.$("input[name=password]"))) await p.type("input[name=password]", FOUNDRY_CLAVE);
  await Promise.all([
    p.waitForNavigation({ timeout: 120_000 }).catch(() => null),
    p.$eval("select[name=userid]", (s) => {
      const boton = s.form?.querySelector("button[name=join], button[type=submit]");
      if (boton) boton.click();
      else s.form?.requestSubmit();
    }),
  ]);
  await p.waitForFunction(() => window.game?.ready, { timeout: 180_000 });
  // Babele 2.7: game.babele.packs (un Map) se llena al cargar las traducciones.
  await p.waitForFunction(
    () => !game.modules.get("babele")?.active || game.babele?.initialized === true || game.babele?.packs?.size > 0,
    { timeout: 90_000 },
  ).catch(() => null);
  await new Promise((r) => setTimeout(r, 3000));
  await p.addScriptTag({ content: paquete.outputFiles[0].text });

  leidos = await p.evaluate(async () => {
    const { textoPlano } = window.__hdaConjuros;
    const PF1 = CONFIG.PF1 ?? {};
    const loc = (mapa, k) => {
      const v = mapa?.[k];
      const t = typeof v === "string" ? v : v?.label;
      return t ? game.i18n.localize(t) : (k ?? "");
    };
    // learnedAt.class: {cleric: 3} o, en versiones viejas, [["cleric", 3]].
    const comoObjeto = (v) => {
      if (Array.isArray(v)) return Object.fromEntries(v.filter((x) => Array.isArray(x) && x.length >= 2).map(([k, n]) => [String(k), Number(n)]));
      return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, n]) => [k, Number(n)]).filter(([, n]) => Number.isFinite(n))) : {};
    };
    const componentes = (s) => {
      const c = s.components ?? {};
      const m = s.materials ?? {};
      return [c.verbal && "V", c.somatic && "S", c.thought && "P", c.emotion && "E",
        c.material && `M${m.value ? ` (${m.value})` : ""}`, c.focus && `F${m.focus ? ` (${m.focus})` : ""}`,
        c.divineFocus && "FD"].filter(Boolean).join(", ");
    };
    // pf1 dice «expansión de 20 pies (6 m)»: en la app, solo pies.
    const sinMetros = (t) => String(t ?? "").replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*(?:m|km|metros?)\s*\)/g, "");
    // «@cl» asaltos → «1 asalto/nivel»; «10» minutos → «10 minutos».
    const SINGULAR = { turn: "turno", round: "asalto", minute: "minuto", hour: "hora", day: "día", month: "mes", year: "año" };
    const duracionDe = (d) => {
      if (!d?.units) return "";
      const plural = loc(PF1.timePeriods, d.units);
      const v = String(d.value ?? "").trim();
      if (!v || !(d.units in SINGULAR)) return plural;
      const u = (n) => (n === "1" ? SINGULAR[d.units] : plural.toLowerCase());
      const nivel = v.match(/^(?:(\d+)\s*\*\s*)?@cl(?:\s*\*\s*(\d+))?$/);
      const texto = nivel ? `${nivel[1] ?? nivel[2] ?? "1"} ${u(nivel[1] ?? nivel[2] ?? "1")}/nivel`
        : /^\d+$/.test(v) ? `${v} ${u(v)}` : `${v.replace(/@cl/g, "NL")} ${plural.toLowerCase()}`;
      return d.dismiss ? `${texto} (D)` : texto;
    };
    // Los compendios del mundo (lo que hace el máster) no van: el catálogo lo leen los jugadores.
    const packs = game.packs.filter((k) => k.documentName === "Item" && !k.collection.startsWith("world.") && k.index.some((e) => e.type === "spell"));
    const filas = [];
    const porPack = {};
    for (const pack of packs) {
      const docs = (await pack.getDocuments()).filter((d) => d.type === "spell");
      porPack[pack.collection] = docs.length;
      for (const d of docs) {
        const s = d.system ?? {};
        const a = (s.actions ?? [])[0] ?? {};
        const ALCANCES = { close: "25 pies + 5 pies/2 niveles", medium: "100 pies + 10 pies/nivel", long: "400 pies + 40 pies/nivel" };
        const alcance = a.range?.units === "ft" ? `${a.range.value} pies`
          : a.range?.units in ALCANCES ? `${loc(PF1.distanceUnits, a.range.units)} (${ALCANCES[a.range.units]})`
          : loc(PF1.distanceUnits, a.range?.units);
        const duracion = duracionDe(a.duration);
        const tiempo = a.activation?.type ? `${a.activation.cost && a.activation.cost !== 1 ? `${a.activation.cost} ` : ""}${loc(PF1.abilityActivationTypes, a.activation.type)}`.trim() : "";
        const datos = Object.fromEntries(Object.entries({
          componentes: componentes(s), tiempo, alcance, objetivo: sinMetros(a.target?.value), area: sinMetros(typeof a.area === "string" ? a.area : a.area?.value),
          duracion, salvacion: a.save?.description || (a.save?.type ? loc(PF1.savingThrows, a.save.type) : ""), rc: s.sr ? "Sí" : "",
        }).filter(([, v]) => v));
        const learned = s.learnedAt ?? {};
        const dominios = Object.fromEntries(["domain", "subDomain", "elementalSchool", "bloodline"]
          .map((k) => [k, comoObjeto(learned[k])]).filter(([, v]) => Object.keys(v).length));
        filas.push({
          uuid: d.uuid, nombre: d.name, ingles: d.flags?.babele?.originalName ?? d.name,
          escuela: loc(PF1.spellSchools, s.school), clases: comoObjeto(learned.class), dominios, datos,
          texto: sinMetros(textoPlano(s.description?.value)),
        });
      }
    }
    return { filas, porPack, traducidos: filas.filter((f) => f.ingles !== f.nombre).length };
  });
} finally {
  await navegador.close();
}

const { filas, porPack, traducidos } = leidos;
for (const [k, n] of Object.entries(porPack)) console.log(`· ${k}: ${n} conjuros`);
console.log(`${filas.length} conjuros (${traducidos} con nombre traducido; ${filas.filter((f) => !Object.keys(f.clases).length).length} sin clase).`);
if (traducidos < filas.length / 2) console.warn("⚠ Pocos nombres traducidos: ¿ha cargado Babele? Repite en un rato.");
const clases = {};
for (const f of filas) for (const k of Object.keys(f.clases)) clases[k] = (clases[k] ?? 0) + 1;
console.log("Por clase:", Object.entries(clases).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · "));
if (prueba) {
  console.log("\n(prueba: no se ha guardado nada)");
  for (const n of ["Bless", "Fireball", "Prayer", "Mage Armor"]) {
    const f = filas.find((x) => x.ingles === n);
    if (f) console.log(JSON.stringify({ ...f, texto: f.texto.slice(0, 160) }));
  }
  process.exit(0);
}

for (let i = 0; i < filas.length; i += 200) {
  const tanda = JSON.stringify(filas.slice(i, i + 200));
  await sql(`
    insert into public.conjuros_catalogo (uuid, nombre, ingles, escuela, clases, dominios, datos, texto, actualizado_at)
    select t.uuid, t.nombre, t.ingles, t.escuela, coalesce(t.clases, '{}'), coalesce(t.dominios, '{}'), coalesce(t.datos, '{}'), coalesce(t.texto, ''), now()
    from jsonb_to_recordset(${literal(tanda)}::jsonb) as t(uuid text, nombre text, ingles text, escuela text, clases jsonb, dominios jsonb, datos jsonb, texto text)
    on conflict (uuid) do update set nombre = excluded.nombre, ingles = excluded.ingles, escuela = excluded.escuela,
      clases = excluded.clases, dominios = excluded.dominios, datos = excluded.datos, texto = excluded.texto, actualizado_at = now();`);
  process.stdout.write(`\rGuardados ${Math.min(i + 200, filas.length)} de ${filas.length}`);
}
console.log("\nHecho.");
