#!/usr/bin/env node
/* =============================================================================
   La Hermandad del Alba · bot de voces

   Entra en el canal de voz de Discord donde se juega y dice QUIÉN habla, nada
   más. No graba ni oye: @discordjs/voice marca a alguien como «hablando» al
   llegarle un paquete suyo, ANTES de descifrarlo, y solo descifra si alguien se
   suscribe a su audio. Este bot no se suscribe nunca, así que el audio no se
   descifra, no se decodifica y no se guarda.

   Lo cuenta por un WebSocket en 127.0.0.1 (solo este PC). Allí se conecta el
   módulo de Foundry «hermandad-voces» en el navegador del máster, que lo
   reparte a todos los jugadores.

   Mensajes que manda (JSON):
     { t: "hola",     canal, miembros, hablando }  al conectarse el módulo
     { t: "miembros", canal, miembros }           alguien entra o sale del canal
     { t: "habla",    id, on }                    empieza (on) o termina de hablar

   Configuración: config.json, junto a este fichero (ver config.ejemplo.json).
   ============================================================================= */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, Events, GatewayIntentBits } from "discord.js";
import {
  joinVoiceChannel, getVoiceConnection, entersState, VoiceConnectionStatus,
} from "@discordjs/voice";
import { WebSocketServer } from "ws";

const aqui = dirname(fileURLToPath(import.meta.url));
const log = (...a) => console.log(new Date().toLocaleTimeString("es-ES"), "·", ...a);

/* --------------------------------------------------------- configuración -- */

let cfg;
try {
  cfg = JSON.parse(readFileSync(join(aqui, "config.json"), "utf8"));
} catch (e) {
  console.error("No encuentro config.json (o no es JSON válido). Copia config.ejemplo.json a config.json y rellénalo.");
  console.error(String(e?.message ?? e));
  process.exit(1);
}
const TOKEN = String(cfg.token ?? "").trim();
const SERVIDOR = String(cfg.servidor ?? "").trim();
const CANAL_FIJO = String(cfg.canal ?? "").trim();
const SEGUIR = String(cfg.seguir ?? "").trim();
const PUERTO = Number(cfg.puerto ?? 30333);
// Un silencio más corto que esto se considera la misma frase (evita parpadeos).
const PAUSA_MS = Number(cfg.pausa_ms ?? 700);

if (!TOKEN || !SERVIDOR || (!CANAL_FIJO && !SEGUIR)) {
  console.error("config.json necesita «token», «servidor» y, además, «canal» o «seguir».");
  process.exit(1);
}

/* ------------------------------------------------- IP de casa (DuckDNS) -- */
// Opcional: si la IP de casa cambia, el nombre de DuckDNS (el del HTTPS de
// Foundry) se queda apuntando a la vieja. Con «duckdns» (la URL de actualizar
// de duckdns.org), el bot la avisa al arrancar y cada 5 minutos.
const DUCKDNS = String(cfg.duckdns ?? "").trim();
async function actualizarDuckdns() {
  try {
    const r = await (await fetch(DUCKDNS)).text();
    if (r.trim() !== "OK") log("DuckDNS no acepta la actualización:", r.trim());
  } catch (e) {
    log("No llego a DuckDNS:", e.message);
  }
}
if (DUCKDNS) {
  actualizarDuckdns();
  setInterval(actualizarDuckdns, 5 * 60_000);
}

/* ------------------------------------------------------------- websocket -- */

const wss = new WebSocketServer({ host: "127.0.0.1", port: PUERTO });
const enviar = (msg) => {
  const t = JSON.stringify(msg);
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(t);
};
wss.on("listening", () => log(`Esperando al módulo de Foundry en ws://localhost:${PUERTO}`));
wss.on("error", (e) => {
  console.error(`No puedo abrir el puerto ${PUERTO}: ${e.message}. ¿Hay otro bot abierto?`);
  process.exit(1);
});
wss.on("connection", (ws) => {
  log("Módulo de Foundry conectado.");
  ws.send(JSON.stringify({ t: "hola", ...estadoCanal(), hablando: [...hablando] }));
  ws.on("close", () => log("Módulo de Foundry desconectado."));
});

/* --------------------------------------------------------------- discord -- */

const cliente = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
let canalActual = null; // el VoiceChannel donde está el bot
const hablando = new Set(); // ids de Discord que están hablando ahora
const pausas = new Map(); // id → temporizador del «ha dejado de hablar»

function estadoCanal() {
  if (!canalActual) return { canal: null, miembros: [] };
  const miembros = [...canalActual.members.values()]
    .filter((m) => !m.user.bot)
    .map((m) => ({ id: m.id, nombre: m.displayName }));
  return { canal: { id: canalActual.id, nombre: canalActual.name }, miembros };
}

const avisarMiembros = () => enviar({ t: "miembros", ...estadoCanal() });

function empieza(id) {
  const p = pausas.get(id);
  if (p) { clearTimeout(p); pausas.delete(id); return; } // seguía la misma frase
  if (hablando.has(id)) return;
  if (canalActual?.members.get(id)?.user.bot) return;
  hablando.add(id);
  enviar({ t: "habla", id, on: true });
}

function termina(id) {
  if (!hablando.has(id) || pausas.has(id)) return;
  pausas.set(id, setTimeout(() => {
    pausas.delete(id);
    hablando.delete(id);
    enviar({ t: "habla", id, on: false });
  }, PAUSA_MS));
}

function callarTodos() {
  for (const p of pausas.values()) clearTimeout(p);
  pausas.clear();
  for (const id of hablando) enviar({ t: "habla", id, on: false });
  hablando.clear();
}

function salir() {
  getVoiceConnection(SERVIDOR)?.destroy();
  if (canalActual) log(`Salgo de «${canalActual.name}».`);
  canalActual = null;
  callarTodos();
  avisarMiembros();
}

async function entrar(canal) {
  if (canalActual?.id === canal.id && getVoiceConnection(SERVIDOR)) return;
  callarTodos();
  // Al cambiar de canal, conexión nueva: reusar la vieja duplicaría los oyentes.
  getVoiceConnection(SERVIDOR)?.destroy();
  canalActual = canal;
  const conexion = joinVoiceChannel({
    channelId: canal.id,
    guildId: canal.guild.id,
    adapterCreator: canal.guild.voiceAdapterCreator,
    // Silenciado (no habla nunca) pero SIN ensordecer: si se ensordece, Discord
    // no le manda paquetes y no sabría quién habla.
    selfMute: true,
    selfDeaf: false,
  });
  conexion.receiver.speaking.on("start", empieza);
  conexion.receiver.speaking.on("end", termina);

  conexion.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      // Se está moviendo de canal o reconectando: dejarle unos segundos.
      await Promise.race([
        entersState(conexion, VoiceConnectionStatus.Signalling, 5_000),
        entersState(conexion, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      conexion.destroy();
      canalActual = null;
      callarTodos();
      log("Se cortó la conexión de voz; reintento en 5 s.");
      setTimeout(() => colocarse().catch((e) => log("Error al volver:", e.message)), 5_000);
    }
  });

  try {
    await entersState(conexion, VoiceConnectionStatus.Ready, 20_000);
    log(`Escuchando quién habla en «${canal.name}».`);
  } catch (e) {
    log(`No consigo entrar en «${canal.name}»: ${e.message}`);
  }
  avisarMiembros();
}

/** Va donde le toca: al canal fijo, o al canal donde esté la persona a seguir. */
async function colocarse() {
  const servidor = await cliente.guilds.fetch(SERVIDOR);
  if (CANAL_FIJO) {
    const canal = await servidor.channels.fetch(CANAL_FIJO);
    if (!canal?.isVoiceBased()) throw new Error(`El canal ${CANAL_FIJO} no es de voz.`);
    return entrar(canal);
  }
  const canal = servidor.voiceStates.cache.get(SEGUIR)?.channel;
  if (canal) return entrar(canal);
  if (canalActual) salir();
  else log("La persona a seguir no está en ningún canal de voz; espero a que entre.");
}

cliente.on(Events.VoiceStateUpdate, (antes, ahora) => {
  if (ahora.guild.id !== SERVIDOR) return;
  if (ahora.id === cliente.user.id) return;
  // Seguir al máster: entra, cambia de canal o se va.
  if (!CANAL_FIJO && ahora.id === SEGUIR && antes.channelId !== ahora.channelId) {
    colocarse().catch((e) => log("Error al seguir:", e.message));
    return;
  }
  if (!canalActual) return;
  if (antes.channelId === canalActual.id || ahora.channelId === canalActual.id) {
    // Si alguien se va mientras habla, que no se quede colgado en pantalla.
    if (ahora.channelId !== canalActual.id && hablando.has(ahora.id)) {
      clearTimeout(pausas.get(ahora.id));
      pausas.delete(ahora.id);
      hablando.delete(ahora.id);
      enviar({ t: "habla", id: ahora.id, on: false });
    }
    avisarMiembros();
  }
});

cliente.once(Events.ClientReady, async (c) => {
  log(`Conectado a Discord como ${c.user.tag}.`);
  try {
    await colocarse();
  } catch (e) {
    console.error("No puedo colocarme:", e.message);
    console.error("Revisa «servidor», «canal» y «seguir» en config.json, y que el bot esté invitado al servidor.");
  }
});

function cerrar() {
  log("Cerrando…");
  salir();
  wss.close();
  cliente.destroy().finally(() => process.exit(0));
}
process.on("SIGINT", cerrar);
process.on("SIGTERM", cerrar);

cliente.login(TOKEN).catch((e) => {
  console.error("Discord no acepta el token:", e.message);
  process.exit(1);
});
