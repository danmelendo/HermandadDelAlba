// =============================================================================
// La Hermandad del Alba · puente con Discord (Supabase Edge Function, Deno)
//
// La llaman pg_cron (cada minuto) y los triggers de la base de datos, siempre
// por avisar_discord(), con la cabecera x-roleros-clave. En cada pasada:
//   1. crea el webhook de los canales que aún no lo tienen,
//   2. manda las publicaciones nuevas de la web (con el nombre del personaje);
//      lo que cuelga de un hilo de la web va a un hilo de Discord abierto sobre
//      el mensaje de la raíz,
//   3. cambia en Discord lo que se corrigió en la web (erratas),
//   4. manda las imágenes aprobadas y las respuestas del máster,
//   5. pone, cambia o quita los anuncios de las misiones del tablón,
//   6. borra de Discord lo que se retiró en la web,
//   7. lee lo nuevo de cada canal, y de sus hilos, y lo mete en la crónica
//      (lo escrito en un hilo entra como respuesta a ese hilo de la web).
//
// Secretos de la función: DISCORD_TOKEN (bot) y ROLEROS_CLAVE. SUPABASE_URL y
// SUPABASE_SERVICE_ROLE_KEY los pone Supabase. Opcional: APP_URL.
// El bot necesita en Discord: "Message Content Intent" activado y, en cada
// canal, ver, leer el historial y gestionar webhooks.
// =============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { interpretar } from "./interpretar.ts";

const API = "https://discord.com/api/v10";
const TOKEN = Deno.env.get("DISCORD_TOKEN") ?? "";
const CLAVE = Deno.env.get("ROLEROS_CLAVE") ?? "";
const APP_URL = Deno.env.get("APP_URL") ?? "https://danmelendo.github.io/HermandadDelAlba/";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

/* ------------------------------------------------------------- tipos ---- */

const NOMBRE_TIPO: Record<string, string> = {
  pensamiento: "Pensamiento", charla: "Charla", accion: "Acción", entre_pj: "Con otro personaje",
  comercio: "Comercio", trueque: "Trueque", prueba: "Prueba", entrenamiento: "Entrenamiento",
  artesania: "Artesanía", profesion: "Profesión", investigar: "Investigar", narracion: "Narración",
};
const sgn = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/** "🎲 **Sigilo**: 14 +7 +2 = **23**" (con aviso de 20 o 1 natural), o "🎲 **2d6**: 4 + 1 +3 = **8**". */
function lineaDados(p: { habilidad: string; dado: number | null; bono: number; extra: number; modo: string; tirada: number; dados?: number[] | null }): string {
  if (p.dados) return `🎲 **${p.habilidad}**: ${p.dados.join(" + ")}${p.extra ? ` ${sgn(p.extra)}` : ""} = **${p.tirada}**`;
  const toma = p.modo === "10" || p.modo === "20" ? `toma ${p.modo}: ` : "";
  const cuenta = [String(p.dado), sgn(p.bono), ...(p.extra ? [sgn(p.extra)] : [])].join(" ");
  const natural = p.modo === "d20" && p.dado === 20 ? " · ¡20 natural!" : p.modo === "d20" && p.dado === 1 ? " · 1 natural" : "";
  return `🎲 **${p.habilidad}**: ${toma}${cuenta} = **${p.tirada}**${natural}`;
}

const RESULTADO: Record<string, string> = { exito: "Éxito", parcial: "Éxito parcial", fallo: "Fallo", sin_tirada: "Sin tirada" };


/* ------------------------------------------------------- Discord HTTP ---- */

class Limite extends Error {}

async function llamar(url: string, init: RequestInit = {}, conBot = true): Promise<Response> {
  for (let intento = 0; intento < 2; intento++) {
    const r = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(conBot ? { Authorization: `Bot ${TOKEN}` } : {}), ...(init.headers ?? {}) },
    });
    if (r.status !== 429) return r;
    const espera = Number((await r.json().catch(() => ({}))).retry_after ?? 5);
    if (espera > 3 || intento === 1) throw new Limite(`Discord pide esperar ${espera}s`);
    await new Promise((ok) => setTimeout(ok, espera * 1000 + 100));
  }
  throw new Limite("Discord");
}

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw new Error(`Discord ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return (r.status === 204 ? null : await r.json()) as T;
}

/** Nombre válido para un webhook (Discord no deja "discord" ni "clyde"). */
const usuario = (s: string) => (s.replace(/discord/gi, "d1scord").replace(/clyde/gi, "c1yde").trim() || "Alguien").slice(0, 80);

/** Discord corta en 2000 caracteres: se trocea por líneas. */
function trozos(texto: string, max = 1900): string[] {
  const out: string[] = [];
  let resto = texto;
  while (resto.length > max) {
    let corte = resto.lastIndexOf("\n", max);
    if (corte < max / 2) corte = resto.lastIndexOf(" ", max);
    if (corte < max / 2) corte = max;
    out.push(resto.slice(0, corte));
    resto = resto.slice(corte).trimStart();
  }
  out.push(resto);
  return out;
}

async function porWebhook(webhook: string, cuerpo: Record<string, unknown>, hilo: string | null = null): Promise<{ id: string }> {
  return json(await llamar(`${webhook}?wait=true${hilo ? `&thread_id=${hilo}` : ""}`, {
    method: "POST",
    body: JSON.stringify({ allowed_mentions: { parse: [] }, ...cuerpo }),
  }, false));
}

/* ---------------------------------------------------------------- hilos ---- */
/* Lo que cuelga de un hilo de la app sale en un hilo de Discord abierto sobre el
   mensaje de la raíz (un hilo abierto sobre un mensaje tiene su mismo id). */

const ARCHIVADO = 50083;   // «Thread is archived»
const YA_HAY_HILO = 160004; // «A thread has already been created for this message»
const hilosAbiertos = new Map<number, Promise<string | null>>();

/** El hilo de Discord de una raíz de la app (lo abre si hace falta); null si la raíz no está en Discord. */
function hiloDe(c: CanalD, raizId: number): Promise<string | null> {
  if (!hilosAbiertos.has(raizId)) {
    hilosAbiertos.set(raizId, abrirHilo(c, raizId).catch((e) => {
      console.error("hilo", raizId, e);
      return null; // sin hilo: sale suelto en el canal, como antes
    }));
  }
  return hilosAbiertos.get(raizId)!;
}

async function abrirHilo(c: CanalD, raizId: number): Promise<string | null> {
  const { data: r } = await db.from("publicaciones").select("autor, texto, discord_id, discord_hilo, origen").eq("id", raizId).maybeSingle();
  if (!r?.discord_id) return null;
  if (r.discord_hilo) return r.discord_hilo;
  const resumen = String(r.texto ?? "").replace(/[*_~`>#|[\]]/g, "").replace(/\s+/g, " ").trim();
  const nombre = (resumen && resumen !== "…" ? `${r.autor}: ${resumen}` : r.autor).slice(0, 90) || "Hilo";
  const res = await llamar(`${API}/channels/${c.channel_id}/messages/${r.discord_id}/threads`, {
    method: "POST",
    body: JSON.stringify({ name: nombre, auto_archive_duration: 10080 }),
  });
  let id: string;
  if (res.ok) id = (await res.json()).id;
  else {
    const err = await res.json().catch(() => ({}));
    if (err.code !== YA_HAY_HILO) throw new Error(`Discord ${res.status} al abrir el hilo: ${JSON.stringify(err).slice(0, 200)}`);
    id = r.discord_id;
  }
  await db.from("publicaciones").update({ discord_hilo: id }).eq("id", raizId);
  return id;
}

/** Manda por el webhook, dentro del hilo si lo hay (y lo desarchiva si hace falta). */
async function mandar(c: CanalD, cuerpo: Record<string, unknown>, hilo: string | null): Promise<{ id: string }> {
  if (!hilo) return porWebhook(c.webhook_url!, cuerpo);
  let m: { id: string };
  try {
    m = await porWebhook(c.webhook_url!, cuerpo, hilo);
  } catch (e) {
    if (!(e instanceof Error) || !e.message.includes(String(ARCHIVADO))) throw e;
    await json(await llamar(`${API}/channels/${hilo}`, { method: "PATCH", body: JSON.stringify({ archived: false }) }));
    m = await porWebhook(c.webhook_url!, cuerpo, hilo);
  }
  await db.from("discord_en_hilo").upsert({ message_id: m.id, hilo });
  return m;
}

/** «?thread_id=…» si ese mensaje de la web salió dentro de un hilo. */
async function enQueHilo(mensaje: string): Promise<string> {
  const { data } = await db.from("discord_en_hilo").select("hilo").eq("message_id", mensaje).maybeSingle();
  return data?.hilo ? `?thread_id=${data.hilo}` : "";
}

/* ---------------------------------------------------------- utilidades ---- */

type CanalD = {
  canal_id: number; channel_id: string; guild_id: string | null; webhook_url: string | null; ultimo_mensaje: string | null;
  canales: { campana_id: string; nombre: string; tablon: boolean; activo: boolean };
};

async function nombresPJ(ids: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  if (!ids.length) return m;
  const { data: js } = await db.from("jugadores").select("id, nombre").in("id", ids);
  const { data: fs } = await db.from("fichas").select("jugador_id, datos->>nombre").in("jugador_id", ids);
  for (const j of js ?? []) m.set(j.id, j.nombre);
  for (const f of (fs ?? []) as { jugador_id: string; nombre: string | null }[]) if (f.nombre?.trim()) m.set(f.jugador_id, f.nombre.trim());
  return m;
}

/** Con quién va (personajes y PNJ), o null. */
function conQuien(p: { destinatario: string | null; con?: string[] | null; con_pnj?: string[] | null }, nombres: Map<string, string>): string | null {
  const ids = p.con?.length ? p.con : p.destinatario ? [p.destinatario] : [];
  const todos = [...ids.map((id) => nombres.get(id) ?? id), ...(p.con_pnj ?? [])];
  if (!todos.length) return null;
  return todos.length === 1 ? todos[0] : `${todos.slice(0, -1).join(", ")} y ${todos.at(-1)}`;
}

/* El retrato del personaje (el de la app) como avatar del mensaje. Discord
   necesita una URL pública: se sube a un bucket público con el hash de la
   imagen como nombre (impredecible, y cambia si cambia el retrato, así que
   Discord no se queda con la vieja). Sin retrato, sin avatar. */
const BUCKET = "retratos-discord";
const avatares = new Map<string, Promise<string | null>>();
let bucketListo: Promise<unknown> | null = null;
function avatar(jugadorId: string | null): Promise<string | null> {
  if (!jugadorId) return Promise.resolve(null);
  if (!avatares.has(jugadorId)) avatares.set(jugadorId, subirAvatar(jugadorId).catch(() => null));
  return avatares.get(jugadorId)!;
}
async function subirAvatar(jugadorId: string): Promise<string | null> {
  const { data } = await db.from("retratos").select("imagen").eq("jugador_id", jugadorId).maybeSingle();
  return subirPublica(data?.imagen ?? "");
}

/** Sube una imagen (data URL) al bucket público y da su URL; null si no es una imagen.
    El nombre es el hash: la misma imagen no se sube dos veces. */
async function subirPublica(dataUrl: string): Promise<string | null> {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 16))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const ruta = `${hash}.${m[1].split("/")[1].replace("jpeg", "jpg")}`;
  bucketListo ??= db.storage.createBucket(BUCKET, { public: true }).catch(() => null);
  await bucketListo;
  const { error } = await db.storage.from(BUCKET).upload(ruta, bytes, { contentType: m[1], upsert: false, cacheControl: "31536000" });
  if (error && !/exist|duplicate/i.test(error.message)) throw error;
  return db.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
}

/* Un prefijo (« *(a Zaraki)* », «**[Acción]**») delante de un texto con formato:
   si el texto empieza por algo que en Discord solo vale a principio de línea
   (título, cita, lista, código), el prefijo va en su propia línea. */
const DE_LINEA = /^(#{1,3} |-# |>>> |> |```|\s*[-*] |\s*\d{1,9}\. )/;
const conPrefijo = (prefijo: string, texto: string) => `${prefijo}${DE_LINEA.test(texto) ? "\n" : " "}${texto}`;

const enlace = (c: CanalD | undefined, mensaje: string | null) =>
  c?.guild_id && mensaje ? `https://discord.com/channels/${c.guild_id}/${c.channel_id}/${mensaje}` : null;

/* ------------------------------------------------------------- pasos ---- */

async function webhooks(canales: CanalD[]) {
  for (const c of canales.filter((x) => !x.webhook_url)) {
    const w = await json<{ id: string; token: string; guild_id?: string }>(
      await llamar(`${API}/channels/${c.channel_id}/webhooks`, { method: "POST", body: JSON.stringify({ name: "Hermandad del Alba" }) }),
    );
    c.webhook_url = `${API}/webhooks/${w.id}/${w.token}`;
    c.guild_id = w.guild_id ?? c.guild_id;
    await db.from("canales_discord").update({ webhook_url: c.webhook_url, guild_id: c.guild_id }).eq("canal_id", c.canal_id);
  }
}

/** El mensaje de Discord de una publicación de la web (no las peticiones de tirada). */
// deno-lint-ignore no-explicit-any
async function textoDe(p: any, c: CanalD, nombres: Map<string, string>, enHilo = false): Promise<string> {
  let texto: string;
  // En una respuesta, `con` es a quién se suma al hilo.
  const con = conQuien(p, nombres);
  if (p.tipo === "pensamiento") {
    // En cursiva entera solo si es una línea sin formato propio (si no, se rompería).
    texto = /[\n*_]/.test(p.texto) ? conPrefijo("💭", p.texto) : `💭 *${p.texto}*`;
  } else if (p.tipo === "charla" || p.tipo === "narracion") texto = con ? conPrefijo(`**${p.responde_a ? "Suma a" : "Con"} ${con}:**`, p.texto) : p.texto;
  else texto = conPrefijo(`**[${NOMBRE_TIPO[p.tipo] ?? p.tipo}${con ? ` · ${p.responde_a ? "suma a" : "con"} ${con}` : ""}]**`, p.texto);
  if (p.tirada !== null && p.habilidad) texto = `${lineaDados(p)}\n${texto}`;
  // «Continuar» del máster: resultado y efectos sin cerrar el hilo.
  if (p.tipo === "narracion" && p.resultado) texto = texto === "…" ? `**${RESULTADO[p.resultado] ?? p.resultado}**` : conPrefijo(`**${RESULTADO[p.resultado] ?? p.resultado}** ·`, texto);
  for (const e of (p.efectos ?? []) as { nombre: string; oro: number | null; recibe: { item: string; cantidad: number; de?: string }[] }[]) {
    const cosas: string[] = [];
    if (e.oro) cosas.push(`${e.oro > 0 ? "+" : "−"}${Math.abs(e.oro)} po`);
    if (e.recibe.length) cosas.push(`recibe ${e.recibe.map((r) => `${r.item}${r.cantidad > 1 ? ` ×${r.cantidad}` : ""}${r.de ? ` (de ${r.de})` : ""}`).join(", ")}`);
    if (cosas.length) texto += `\n-# ${e.nombre}: ${cosas.join(" · ")}`;
  }
  // Respuesta de un hilo de la app que en Discord sale suelta (sin hilo): se dice de cuál es.
  if (p.responde_a && !enHilo) {
    const { data: raiz } = await db.from("publicaciones").select("autor, texto, discord_id").eq("id", p.responde_a).maybeSingle();
    if (raiz) {
      const link = enlace(c, raiz.discord_id);
      texto += `\n-# ↪ en el hilo de ${raiz.autor}: «${String(raiz.texto).slice(0, 60)}${String(raiz.texto).length > 60 ? "…" : ""}»${link ? ` ${link}` : ""}`;
    }
  }
  if (p.estado === "pendiente") texto += "\n-# ⏳ espera al máster";
  return texto;
}

/* Lo que se corrigió en la web (erratas): se cambia el mensaje que ya salió.
   Si el texto ya no cabe en un mensaje, se cambia el primero y se dice. */
async function ediciones(canales: CanalD[]) {
  const { data } = await db.from("publicaciones").select("*").eq("editar_discord", true).eq("a_discord", false).order("id").limit(25);
  const pubs = data ?? [];
  const nombres = await nombresPJ(pubs.flatMap((p) => [p.destinatario, p.para, ...(p.con ?? [])]).filter(Boolean));
  for (const p of pubs) {
    const c = canales.find((x) => x.canal_id === p.canal_id);
    if (c?.webhook_url && p.discord_id && p.origen !== "discord") {
      const donde = await enQueHilo(p.discord_id);
      let texto: string;
      if (p.tipo === "peticion") {
        // La petición: solo cambia la línea de texto del máster (la segunda).
        const r = await llamar(`${c.webhook_url}/messages/${p.discord_id}${donde}`, { method: "GET" }, false);
        if (!r.ok) texto = "";
        else {
          const lineas = String((await r.json()).content ?? "").split("\n");
          const pie = lineas.filter((l) => l.startsWith("-# "));
          texto = [lineas[0], ...(p.texto && p.texto !== "Tira." ? [p.texto] : []), ...pie].join("\n");
        }
      } else texto = await textoDe(p, c, nombres, donde !== "");
      if (texto) {
        const partes = trozos(texto);
        const contenido = partes.length > 1 ? `${partes[0]}\n-# (sigue en la web)` : partes[0];
        const r = await llamar(`${c.webhook_url}/messages/${p.discord_id}${donde}`, {
          method: "PATCH", body: JSON.stringify({ content: contenido, allowed_mentions: { parse: [] } }),
        }, false);
        if (!r.ok && r.status !== 404) throw new Error(`Discord ${r.status} al editar`);
      }
    }
    await db.from("publicaciones").update({ editar_discord: false }).eq("id", p.id);
  }
}

async function publicaciones(canales: CanalD[]) {
  const { data } = await db.from("publicaciones").select("*").eq("a_discord", true).order("id").limit(25);
  const pubs = data ?? [];
  const nombres = await nombresPJ(pubs.flatMap((p) => [p.destinatario, p.para, ...(p.con ?? [])]).filter(Boolean));
  for (const p of pubs) {
    const c = canales.find((x) => x.canal_id === p.canal_id);
    if (!c?.webhook_url) {
      await db.from("publicaciones").update({ a_discord: false }).eq("id", p.id);
      continue;
    }
    // Petición de tirada: se menciona a quien tiene que tirar (si se sabe quién es en Discord).
    if (p.tipo === "peticion") {
      const { data: d } = await db.from("discord_autores").select("discord_id").eq("jugador_id", p.para).maybeSingle();
      const quien = nombres.get(p.para) ?? "Alguien";
      const partes = [`🎲 ${d?.discord_id ? `<@${d.discord_id}> ` : ""}**${quien}**, tira **${p.habilidad}**`];
      if (p.modo !== "d20") partes.push(` (tomando ${p.modo})`);
      if (p.extra) partes.push(` con ${sgn(p.extra)}`);
      if (p.cd_visible && p.cd !== null) partes.push(` · CD ${p.cd}`);
      const lineas = [partes.join("") + "."];
      if (p.texto && p.texto !== "Tira.") lineas.push(p.texto);
      const hilo = p.responde_a ? await hiloDe(c, p.responde_a) : null;
      lineas.push(`-# Escribe «tiro» ${hilo ? "aquí" : "en este canal"}, o pulsa Tirar en la web.`);
      const m = await mandar(c, {
        username: "El máster",
        content: lineas.join("\n"),
        allowed_mentions: { users: d?.discord_id ? [d.discord_id] : [] },
      }, hilo);
      await db.from("publicaciones").update({ a_discord: false, discord_id: m.id }).eq("id", p.id);
      continue;
    }
    // Solo imágenes («…» sin más): el texto no sale; las imágenes salen solas al aprobarse (paso «imagenes»).
    if (p.texto === "…" && !p.resultado && p.tirada === null && !(p.efectos ?? []).length) {
      await db.from("publicaciones").update({ a_discord: false }).eq("id", p.id);
      continue;
    }
    const hilo = p.responde_a ? await hiloDe(c, p.responde_a) : null;
    const texto = await textoDe(p, c, nombres, !!hilo);
    let primero: string | null = null;
    // Lo de un personaje (o un PNJ con ficha que lleva el máster) sale con su retrato; lo del narrador, sin él.
    const cara = p.jugador_id ? await avatar(p.jugador_id) : null;
    for (const t of trozos(texto)) {
      const m = await mandar(c, { username: usuario(p.autor), content: t, ...(cara ? { avatar_url: cara } : {}) }, hilo);
      primero ??= m.id;
    }
    await db.from("publicaciones").update({ a_discord: false, discord_id: primero }).eq("id", p.id);
  }
}

/* Imágenes de la crónica ya aprobadas (las del máster lo están siempre): salen a
   nombre de quien las puso, con su retrato, y con de qué mensaje o hilo son. */
async function imagenes(canales: CanalD[]) {
  const { data } = await db.from("imagenes_pub").select("id, publicacion_id, canal_id, imagen").eq("a_discord", true).order("id").limit(10);
  for (const im of data ?? []) {
    const c = canales.find((x) => x.canal_id === im.canal_id);
    const { data: p } = await db.from("publicaciones").select("autor, origen, jugador_id, discord_id, responde_a, texto").eq("id", im.publicacion_id).maybeSingle();
    const url = c?.webhook_url && p ? await subirPublica(im.imagen) : null;
    if (!c?.webhook_url || !p || !url) {
      await db.from("imagenes_pub").update({ a_discord: false }).eq("id", im.id);
      continue;
    }
    let nota = "";
    const hilo = p.responde_a ? await hiloDe(c, p.responde_a) : null;
    const suya = enlace(c, p.discord_id);
    if (suya && !hilo) nota = `-# 📷 de este mensaje: ${suya}`;
    else if (p.responde_a && !hilo) {
      const { data: raiz } = await db.from("publicaciones").select("autor, texto, discord_id").eq("id", p.responde_a).maybeSingle();
      if (raiz) {
        const link = enlace(c, raiz.discord_id);
        nota = `-# ↪ en el hilo de ${raiz.autor}: «${String(raiz.texto).slice(0, 60)}${String(raiz.texto).length > 60 ? "…" : ""}»${link ? ` ${link}` : ""}`;
      }
    }
    const cara = p.jugador_id ? await avatar(p.jugador_id) : null;
    const m = await mandar(c, {
      username: usuario(p.autor),
      ...(cara ? { avatar_url: cara } : {}),
      ...(nota ? { content: nota } : {}),
      embeds: [{ image: { url } }],
    }, hilo);
    await db.from("imagenes_pub").update({ a_discord: false, discord_id: m.id }).eq("id", im.id);
  }
}

async function resoluciones(canales: CanalD[]) {
  const { data } = await db.from("publicaciones").select("*").eq("resolucion_a_discord", true).eq("a_discord", false).order("id").limit(25);
  for (const p of data ?? []) {
    const c = canales.find((x) => x.canal_id === p.canal_id);
    if (!c?.webhook_url) {
      await db.from("publicaciones").update({ resolucion_a_discord: false }).eq("id", p.id);
      continue;
    }
    // Una tirada pedida que el jugador acaba de tirar: el resultado.
    if (p.tipo === "peticion") {
      // Sale a nombre del personaje que ha tirado, con su retrato.
      const quien = (await nombresPJ([p.para])).get(p.para) ?? "Alguien";
      const cara = await avatar(p.para);
      const hilo = p.responde_a ? await hiloDe(c, p.responde_a) : null;
      await mandar(c, { username: usuario(quien), content: lineaDados(p), ...(cara ? { avatar_url: cara } : {}) }, hilo);
      await db.from("publicaciones").update({ resolucion_a_discord: false }).eq("id", p.id);
      continue;
    }
    const titulo = p.estado === "rechazada" ? "Rechazada" : RESULTADO[p.resultado] ?? "Resuelta";
    // En el hilo, si ya lo hay; si no, suelta en el canal, con el enlace al mensaje.
    const hilo = p.discord_hilo ? await hiloDe(c, p.id) : null;
    const link = hilo ? null : enlace(c, p.discord_id);
    const lineas = [`**${titulo}** · ${p.autor}${p.cd !== null && p.tirada !== null ? ` · ${p.tirada} contra CD ${p.cd}` : ""}${link ? ` · ${link}` : ""}`];
    if (p.respuesta_dm) lineas.push(...String(p.respuesta_dm).split("\n").map((l: string) => `> ${l}`));
    for (const e of (p.efectos ?? []) as { nombre: string; oro: number | null; recibe: { item: string; cantidad: number; de?: string }[] }[]) {
      const cosas: string[] = [];
      if (e.oro) cosas.push(`${e.oro > 0 ? "+" : "−"}${Math.abs(e.oro)} po`);
      if (e.recibe.length) cosas.push(`recibe ${e.recibe.map((r) => `${r.item}${r.cantidad > 1 ? ` ×${r.cantidad}` : ""}${r.de ? ` (de ${r.de})` : ""}`).join(", ")}`);
      if (cosas.length) lineas.push(`-# ${e.nombre}: ${cosas.join(" · ")}`);
    }
    for (const t of trozos(lineas.join("\n"))) await mandar(c, { username: "El máster", content: t }, hilo);
    await db.from("publicaciones").update({ resolucion_a_discord: false }).eq("id", p.id);
  }
}

const COLOR_MISION: Record<string, number> = { abierta: 0x4f6b3f, en_curso: 0xc99a3e, cumplida: 0x6e5b47, fallida: 0x8c2318 };
const ESTADO_MISION: Record<string, string> = { abierta: "Abierta", en_curso: "En curso", cumplida: "Cumplida", fallida: "Fallida" };

async function misiones(canales: CanalD[]) {
  const { data } = await db.from("misiones").select("*").eq("a_discord", true).order("id").limit(15);
  for (const m of data ?? []) {
    const c = canales.find((x) => x.canales.campana_id === m.campana_id && x.canales.tablon && x.webhook_url);
    if (!c?.webhook_url) {
      await db.from("misiones").update({ a_discord: false }).eq("id", m.id);
      continue;
    }
    if (!m.visible) {
      if (m.discord_id) {
        const r = await llamar(`${c.webhook_url}/messages/${m.discord_id}`, { method: "DELETE" }, false);
        if (!r.ok && r.status !== 404) throw new Error(`Discord ${r.status} al quitar una misión`);
      }
      await db.from("misiones").update({ a_discord: false, discord_id: null }).eq("id", m.id);
      continue;
    }
    const { data: ap } = await db.from("misiones_apuntados").select("jugador_id").eq("mision_id", m.id).order("created_at");
    const ids = (ap ?? []).map((a) => a.jugador_id);
    const nombres = await nombresPJ(ids);
    const d = (m.detalles ?? {}) as Record<string, string>; // encargos del tablón de Foundry
    const fields = [
      d.tipo && { name: "Tipo", value: d.tipo.slice(0, 200), inline: true },
      d.riesgo && { name: "Riesgo", value: d.riesgo.slice(0, 200), inline: true },
      d.ubicacion && { name: "Dónde", value: d.ubicacion.slice(0, 1000), inline: true },
      d.solicitante && { name: "Solicitante", value: d.solicitante.slice(0, 200), inline: true },
      d.grupo && { name: "Grupo", value: d.grupo.slice(0, 200), inline: true },
      m.recompensa && { name: "Recompensa", value: m.recompensa.slice(0, 1000), inline: true },
      m.nivel && { name: "Nivel", value: m.nivel, inline: true },
      { name: "Estado", value: ESTADO_MISION[m.estado] ?? m.estado, inline: true },
      { name: m.plazas ? `Van (${ids.length}/${m.plazas})` : "Van", value: ids.length ? ids.map((i) => nombres.get(i) ?? i).join(", ") : "Nadie todavía" },
    ].filter(Boolean);
    const cuerpo = {
      username: "Tablón de la Hermandad",
      embeds: [{
        title: m.titulo,
        description: (m.descripcion ?? "").slice(0, 4000) || undefined,
        color: COLOR_MISION[m.estado] ?? 0x6e5b47,
        fields,
        footer: { text: m.estado === "abierta" ? `Apúntate en ${APP_URL}` : "Cerrada" },
      }],
    };
    let id = m.discord_id as string | null;
    if (id) {
      const r = await llamar(`${c.webhook_url}/messages/${id}`, { method: "PATCH", body: JSON.stringify(cuerpo) }, false);
      if (r.status === 404) id = null;
      else await json(r);
    }
    if (!id) id = (await porWebhook(c.webhook_url, cuerpo)).id;
    await db.from("misiones").update({ a_discord: false, discord_id: id }).eq("id", m.id);
  }
}

async function borrados(canales: CanalD[]) {
  const { data } = await db.from("discord_borrar").select("*").order("id").limit(25);
  for (const b of data ?? []) {
    const c = canales.find((x) => x.canal_id === b.canal_id);
    if (c?.webhook_url) {
      const r = await llamar(`${c.webhook_url}/messages/${b.message_id}${await enQueHilo(b.message_id)}`, { method: "DELETE" }, false);
      if (!r.ok && r.status !== 404) throw new Error(`Discord ${r.status} al borrar`);
      await db.from("discord_en_hilo").delete().eq("message_id", b.message_id);
    }
    await db.from("discord_borrar").delete().eq("id", b.id);
  }
}

type Mensaje = {
  id: string; content: string; webhook_id?: string; type: number;
  author: { id: string; username: string; global_name?: string | null; bot?: boolean };
  mentions?: { id: string }[];
  attachments?: { url: string; filename: string }[];
};

type Raiz = { id: number; estado: string; privado: boolean; discord_id: string | null; discord_hilo: string | null; discord_hilo_leido: string | null };
const CERRADO = ["resuelta", "rechazada", "vista"];
// Lo que se puede contestar en un hilo (como responder_hilo en la web).
const DE_RESPUESTA = ["pensamiento", "charla", "accion", "comercio", "entrenamiento", "artesania", "profesion", "investigar"];

/** Un mensaje escrito en Discord, a la crónica. `raiz`: el hilo de la app en cuyo hilo de Discord se escribió. */
async function procesar(msg: Mensaje, c: CanalD, raiz: Raiz | null) {
  if (msg.webhook_id || msg.author.bot || (msg.type !== 0 && msg.type !== 19)) return;
  const campana = c.canales.campana_id;
  const visible = msg.author.global_name || msg.author.username;
  await db.from("discord_autores").upsert(
    { discord_id: msg.author.id, campana_id: campana, nombre: visible, visto_at: new Date().toISOString() },
    { onConflict: "discord_id,campana_id" },
  );
  const adjuntos = (msg.attachments ?? []).map((a) => a.url).join("\n");
  const crudo = [msg.content, adjuntos].filter(Boolean).join("\n").trim();
  if (!crudo) return;

  const { data: yo } = await db.from("discord_autores").select("jugador_id").eq("discord_id", msg.author.id).eq("campana_id", campana).maybeSingle();
  const jugador = yo?.jugador_id ?? null;
  const abierto = raiz && !CERRADO.includes(raiz.estado) ? raiz : null;

  // «tiro»: tira la petición más antigua que el máster le tiene pendiente (en este hilo, si es en un hilo).
  if (jugador && /^\s*(tiro|tirar|tiro el dado|🎲)\s*[.!]*\s*$/i.test(crudo)) {
    let q = db.from("publicaciones").select("id")
      .eq("canal_id", c.canal_id).eq("tipo", "peticion").eq("para", jugador).is("tirada", null);
    if (abierto) q = q.eq("responde_a", abierto.id);
    const { data: pet } = await q.order("id").limit(1).maybeSingle();
    if (pet) {
      // Tira la base de datos; el resultado sale en Discord en el paso de resoluciones.
      const { error } = await db.rpc("tirar_peticion", { p_jugador: jugador, p_id: pet.id });
      if (error) await mandar(c, { username: "Dados", content: `No se ha podido tirar: ${error.message}` }, abierto?.discord_hilo ?? null);
      return;
    }
  }

  const x = interpretar(crudo);
  let destinatario: string | null = null;
  for (const men of msg.mentions ?? []) {
    const { data: d } = await db.from("discord_autores").select("jugador_id").eq("discord_id", men.id).eq("campana_id", campana).maybeSingle();
    if (d?.jugador_id && d.jugador_id !== jugador) { destinatario = d.jugador_id; break; }
  }
  if (x.tipo === "trueque" && !destinatario) x.tipo = "comercio";
  if (x.tipo === "entre_pj" && !destinatario) x.tipo = "accion";
  // Decide el máster: lo que no es hablar o pensar le espera. Los jugadores no tiran por su
  // cuenta (las tiradas las pide el máster); "prueba:" es una intención como cualquier otra.
  if (x.tipo === "prueba") x.tipo = "accion";
  const autor = jugador ? (await nombresPJ([jugador])).get(jugador) ?? visible : visible;
  const comun = {
    canal_id: c.canal_id,
    jugador_id: jugador,
    autor: autor.slice(0, 80),
    texto: (x.texto || crudo).slice(0, 4000),
    que: null,
    origen: "discord",
    discord_id: msg.id,
    created_at: new Date(Number((BigInt(msg.id) >> 22n) + 1420070400000n)).toISOString(),
  };

  if (abierto) {
    // Dentro del hilo: una respuesta al hilo de la app.
    const tipo = DE_RESPUESTA.includes(x.tipo) ? x.tipo : "accion";
    const { data: nueva } = await db.from("publicaciones").upsert(
      { ...comun, tipo, responde_a: abierto.id, privado: abierto.privado, estado: "libre" },
      { onConflict: "discord_id", ignoreDuplicates: true },
    ).select("id");
    // Le toca al máster si es una intención o si el máster ya lleva el hilo (como en la web).
    if (nueva?.length && jugador && abierto.estado === "libre") {
      const { count } = await db.from("publicaciones").select("id", { count: "exact", head: true }).eq("responde_a", abierto.id).eq("origen", "master");
      if (!["pensamiento", "charla"].includes(tipo) || (count ?? 0) > 0) {
        await db.from("publicaciones").update({ estado: "pendiente" }).eq("id", abierto.id).eq("estado", "libre");
        abierto.estado = "pendiente";
      }
    }
    return;
  }

  // En el canal (o en el hilo de algo ya cerrado): una publicación nueva.
  const pide = !!jugador && !["pensamiento", "charla"].includes(x.tipo);
  await db.from("publicaciones").upsert(
    { ...comun, tipo: x.tipo, destinatario, estado: pide ? "pendiente" : "libre" },
    { onConflict: "discord_id", ignoreDuplicates: true },
  );
}

/* Lo escrito dentro de los hilos de Discord abiertos sobre una raíz de la app
   (los abre la app al contestar, o alguien en Discord sobre el mensaje). */
async function hilos(canales: CanalD[]) {
  const activos = canales.filter((x) => x.canales.activo && x.guild_id);
  for (const guild of new Set(activos.map((x) => x.guild_id!))) {
    const { threads } = await json<{ threads: { id: string; parent_id: string; last_message_id: string | null }[] }>(
      await llamar(`${API}/guilds/${guild}/threads/active`),
    );
    for (const t of threads ?? []) {
      const c = activos.find((x) => x.channel_id === t.parent_id);
      if (!c) continue;
      const { data: raices } = await db.from("publicaciones")
        .select("id, estado, privado, discord_id, discord_hilo, discord_hilo_leido")
        .eq("canal_id", c.canal_id).is("responde_a", null)
        .or(`discord_hilo.eq.${t.id},discord_id.eq.${t.id}`).limit(1);
      const raiz = (raices?.[0] ?? null) as Raiz | null;
      if (!raiz) continue;
      if (!raiz.discord_hilo) await db.from("publicaciones").update({ discord_hilo: t.id }).eq("id", raiz.id);
      raiz.discord_hilo = t.id;
      const desde = raiz.discord_hilo_leido ?? t.id;
      if (!t.last_message_id || BigInt(t.last_message_id) <= BigInt(desde)) continue; // nada nuevo
      const msgs = (await json<Mensaje[]>(await llamar(`${API}/channels/${t.id}/messages?limit=50&after=${desde}`)))
        .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
      for (const msg of msgs) await procesar(msg, c, raiz);
      if (msgs.length) await db.from("publicaciones").update({ discord_hilo_leido: msgs[msgs.length - 1].id }).eq("id", raiz.id);
    }
  }
}

async function leer(canales: CanalD[]) {
  for (const c of canales.filter((x) => x.canales.activo)) {
    if (!c.ultimo_mensaje) {
      // Primera vez: se empieza desde ahora, sin traerse el historial.
      const ult = await json<Mensaje[]>(await llamar(`${API}/channels/${c.channel_id}/messages?limit=1`));
      await db.from("canales_discord").update({ ultimo_mensaje: ult[0]?.id ?? "0", leido_at: new Date().toISOString() }).eq("canal_id", c.canal_id);
      continue;
    }
    const msgs = (await json<Mensaje[]>(await llamar(`${API}/channels/${c.channel_id}/messages?limit=50&after=${c.ultimo_mensaje}`)))
      .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    for (const msg of msgs) await procesar(msg, c, null);
    const ultimo = msgs.length ? msgs[msgs.length - 1].id : c.ultimo_mensaje;
    await db.from("canales_discord").update({ ultimo_mensaje: ultimo, leido_at: new Date().toISOString() }).eq("canal_id", c.canal_id);
  }
}

/* -------------------------------------------------------------- entrada -- */

Deno.serve(async (req) => {
  if (!CLAVE || req.headers.get("x-roleros-clave") !== CLAVE) return new Response("No", { status: 401 });
  if (!TOKEN) return Response.json({ ok: false, motivo: "Falta DISCORD_TOKEN" });

  // Cerrojo: una sola pasada a la vez (60 s como mucho).
  const ahora = new Date();
  const { data: cogido } = await db.from("discord_cerrojo")
    .update({ hasta: new Date(ahora.getTime() + 60_000).toISOString() })
    .eq("id", 1).lt("hasta", ahora.toISOString()).select();
  if (!cogido?.length) return Response.json({ ok: true, ocupado: true });

  const hecho: Record<string, string> = {};
  try {
    const { data } = await db.from("canales_discord").select("canal_id, channel_id, guild_id, webhook_url, ultimo_mensaje, canales(campana_id, nombre, tablon, activo)");
    const canales = (data ?? []) as unknown as CanalD[];
    const pasos: [string, (c: CanalD[]) => Promise<void>][] = [
      ["webhooks", webhooks], ["publicaciones", publicaciones], ["ediciones", ediciones], ["imagenes", imagenes], ["resoluciones", resoluciones],
      ["misiones", misiones], ["borrados", borrados], ["leer", leer], ["hilos", hilos],
    ];
    for (const [nombre, paso] of pasos) {
      try {
        await paso(canales);
        hecho[nombre] = "ok";
      } catch (e) {
        hecho[nombre] = e instanceof Error ? e.message : String(e);
        if (e instanceof Limite) break;
      }
    }
  } finally {
    await db.from("discord_cerrojo").update({ hasta: new Date(Date.now() - 1000).toISOString() }).eq("id", 1);
  }
  return Response.json({ ok: true, hecho });
});
