/* =============================================================================
   La Hermandad del Alba · voces (Foundry v13.351 y v12)

   A la derecha de la pantalla, en un aro como el de los tokens, sale quien
   está hablando en el canal de voz de Discord:
     · un jugador: su cámara, si la ha querido poner («Enseñar mi cámara cuando
       hable») y le llega; si no, el retrato de su personaje;
     · el máster: el PNJ que tenga seleccionado (un solo token, no oculto). Sin
       PNJ seleccionado no sale nada.
   Se va unos segundos después de callarse. Como mucho salen «maximo» a la vez.

   De dónde sale quién habla: del bot de voces (bot-voces/bot.mjs), en el PC del
   máster. El navegador del máster (el GM activo) se conecta a su WebSocket en
   localhost, traduce cada id de Discord a un usuario de Foundry (ajuste
   «mapa») y lo reparte a todos por el socket del módulo.

   Las cámaras: el audio/vídeo de Foundry, en modo «solo vídeo» (el audio va por
   Discord). Su tira de cámaras se oculta; los vídeos se pintan aquí.
   ============================================================================= */
import css from "./voces.css?inline";

const MOD = "hermandad-voces";
const SOCKET = `module.${MOD}`;
const MISTERIO = "icons/svg/mystery-man.svg";

type Pnj = { nombre: string; img: string };
type Aviso = { usuario: string; on: boolean; pnj?: Pnj | null };
type Miembro = { id: string; nombre: string };

const log = (...a: unknown[]) => console.log(`${MOD} |`, ...a);
const ajuste = <T = any>(k: string): T => game.settings.get(MOD, k);

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
const normal = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/* ================================================================ aros ==== */

type Tarjeta = { el: HTMLElement; desde: number; habla: boolean; ocultar?: ReturnType<typeof setTimeout> };
const tarjetas = new Map<string, Tarjeta>(); // usuario de Foundry → su aro en pantalla
const hablando = new Map<string, Aviso>(); // quién habla ahora (lo último que se supo)
const esperando = new Map<string, ReturnType<typeof setTimeout>>(); // retraso antes de aparecer
let escenario: HTMLElement | null = null;

function montar() {
  if (escenario) return;
  const estilo = document.createElement("style");
  estilo.id = `${MOD}-css`;
  estilo.textContent = css;
  document.head.append(estilo);
  escenario = document.createElement("div");
  escenario.id = MOD;
  escenario.setAttribute("aria-live", "polite");
  document.body.append(escenario);
  colocar();
  aplicarAjustesVisuales();
}

/** Deja el escenario a la izquierda de la barra lateral (que se pliega). */
function colocar() {
  if (!escenario) return;
  const sb = document.getElementById("sidebar");
  const ancho = sb ? sb.getBoundingClientRect().width : 0;
  escenario.style.setProperty("--hv-derecha", `${Math.round(ancho + 14)}px`);
}

function aplicarAjustesVisuales() {
  escenario?.style.setProperty("--hv-alto", `${ajuste<number>("alto")}px`);
  escenario?.style.setProperty("--hv-max", String(Math.max(1, Number(ajuste("maximo")) || 3)));
  document.body.classList.toggle("hv-sin-camaras", !!ajuste("ocultarCamaras"));
}

/** Lo que se ve de cada uno: el vídeo (si toca) o una imagen, con su nombre. */
function quienEs(aviso: Aviso): { nombre: string; img: string; video: boolean } | null {
  const u = game.users.get(aviso.usuario);
  if (!u) return null;
  if (u.isGM) return aviso.pnj ? { nombre: aviso.pnj.nombre, img: aviso.pnj.img, video: false } : null;
  const pj = u.character;
  let img: string = pj?.img ?? "";
  if (!img || img === MISTERIO) img = pj?.prototypeToken?.texture?.src || u.avatar || MISTERIO;
  return { nombre: pj?.name ?? u.name, img, video: u.flags?.[MOD]?.camara === true };
}

/** La cámara de ese usuario, si el audio/vídeo de Foundry la tiene y está viva. */
async function ponerVideo(usuario: string, video: HTMLVideoElement): Promise<boolean> {
  const av = game.webrtc;
  const cli = av?.client;
  if (!cli) return false;
  if (typeof av.canUserShareVideo === "function" && !av.canUserShareVideo(usuario)) return false;
  let stream: MediaStream | null = null;
  try {
    if (typeof cli.getMediaStreamForUser === "function") stream = cli.getMediaStreamForUser(usuario) ?? null;
    else if (typeof cli.setUserVideo === "function") {
      await cli.setUserVideo(usuario, video);
      stream = (video.srcObject as MediaStream) ?? null;
    }
  } catch (e) {
    log("No consigo la cámara de", usuario, e);
    return false;
  }
  if (!stream?.getVideoTracks().some((t) => t.readyState === "live" && t.enabled)) return false;
  // Solo imagen: el audio va por Discord, aquí no puede sonar nada.
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;
  if (video.srcObject !== stream) video.srcObject = stream;
  video.play().catch(() => { /* el autoplay silenciado no debería fallar */ });
  return true;
}

async function rellenar(t: Tarjeta, aviso: Aviso): Promise<boolean> {
  const q = quienEs(aviso);
  if (!q) return false;
  const marco = String(ajuste("marco") ?? "").trim();
  t.el.classList.toggle("hv-con-marco", !!marco);
  t.el.classList.toggle("hv-propia", aviso.usuario === game.user.id);
  t.el.innerHTML = `
    <div class="hv-aro"><div class="hv-cara"></div>${marco ? `<img class="hv-marco" src="${esc(marco)}" alt="">` : ""}</div>
    <div class="hv-nombre">${esc(q.nombre)}</div>`;
  const cara = t.el.querySelector(".hv-cara")!;
  if (q.video) {
    const v = document.createElement("video");
    if (await ponerVideo(aviso.usuario, v)) { cara.append(v); return true; }
  }
  const img = document.createElement("img");
  img.src = q.img;
  img.alt = "";
  cara.append(img);
  return true;
}

function quitar(usuario: string) {
  const t = tarjetas.get(usuario);
  if (!t) return;
  tarjetas.delete(usuario);
  clearTimeout(t.ocultar);
  t.el.classList.add("hv-sale");
  setTimeout(() => {
    t.el.querySelectorAll("video").forEach((v) => { v.srcObject = null; });
    t.el.remove();
  }, 280);
}

/** Hace sitio: se va primero quien lleve más rato callado, y si todos hablan, el más antiguo. */
function hacerSitio() {
  const max = Math.max(1, Number(ajuste("maximo")) || 3);
  while (tarjetas.size >= max) {
    const lista = [...tarjetas.entries()];
    const callados = lista.filter(([, t]) => !t.habla);
    const [usuario] = (callados.length ? callados : lista).sort((a, b) => a[1].desde - b[1].desde)[0];
    quitar(usuario);
  }
}

async function mostrar(aviso: Aviso) {
  if (!escenario) return;
  const ya = tarjetas.get(aviso.usuario);
  if (ya) {
    clearTimeout(ya.ocultar);
    ya.ocultar = undefined;
    ya.habla = true;
    ya.el.classList.add("hv-habla");
    // El máster ha cambiado de PNJ entre una frase y otra.
    const antes = ya.el.dataset.pnj ?? "";
    const ahora = aviso.pnj ? `${aviso.pnj.nombre}|${aviso.pnj.img}` : "";
    if (game.users.get(aviso.usuario)?.isGM && antes !== ahora) {
      if (!aviso.pnj) { quitar(aviso.usuario); return; }
      ya.el.dataset.pnj = ahora;
      await rellenar(ya, aviso);
    }
    return;
  }
  if (!quienEs(aviso)) return; // el máster sin PNJ seleccionado, o alguien sin usuario
  hacerSitio();
  const el = document.createElement("div");
  el.className = "hv-tarjeta hv-habla";
  if (aviso.pnj) el.dataset.pnj = `${aviso.pnj.nombre}|${aviso.pnj.img}`;
  const t: Tarjeta = { el, desde: Date.now(), habla: true };
  tarjetas.set(aviso.usuario, t);
  if (!(await rellenar(t, aviso))) { tarjetas.delete(aviso.usuario); return; }
  if (tarjetas.get(aviso.usuario) !== t) return; // se quitó mientras cargaba
  // El último en hablar, arriba.
  escenario.prepend(el);
  // Si se calló mientras se preparaba el vídeo, que empiece ya la cuenta atrás.
  if (!hablando.has(aviso.usuario)) callar(aviso.usuario);
}

function callar(usuario: string) {
  const t = tarjetas.get(usuario);
  if (!t) return;
  t.habla = false;
  t.el.classList.remove("hv-habla");
  clearTimeout(t.ocultar);
  const ms = Math.max(0, Number(ajuste("espera")) || 0) * 1000;
  t.ocultar = setTimeout(() => quitar(usuario), ms);
}

/** Lo que llega por el socket (y lo que el propio máster genera). */
function recibir(aviso: Aviso) {
  if (!aviso?.usuario) return;
  if (aviso.on) {
    hablando.set(aviso.usuario, aviso);
    if (tarjetas.has(aviso.usuario)) { mostrar(aviso); return; }
    if (esperando.has(aviso.usuario)) return;
    // Un poco de retraso: una tos o un «mmm» no deberían sacar a nadie.
    const ms = Math.max(0, Number(ajuste("retraso")) || 0);
    esperando.set(aviso.usuario, setTimeout(() => {
      esperando.delete(aviso.usuario);
      const ultimo = hablando.get(aviso.usuario);
      if (ultimo) mostrar(ultimo);
    }, ms));
  } else {
    hablando.delete(aviso.usuario);
    const e = esperando.get(aviso.usuario);
    if (e) { clearTimeout(e); esperando.delete(aviso.usuario); }
    callar(aviso.usuario);
  }
}

/* ======================================== puente con el bot (solo máster) == */

let ws: WebSocket | null = null;
let reintento: ReturnType<typeof setTimeout> | undefined;
let miembros: Miembro[] = [];
let canal: { id: string; nombre: string } | null = null;
let conectado = false;
let avisadoRedLocal = false;
const hablanEnDiscord = new Set<string>(); // ids de Discord, para soltarlos si se cae el bot

const soyPuente = () => !!game.user?.isGM && (game.users.activeGM?.id ?? game.user.id) === game.user.id;

function mapa(): Record<string, string> {
  return { ...(ajuste<Record<string, string>>("mapa") ?? {}) };
}

/** El PNJ que habla: el único token seleccionado por el máster, si no está oculto. */
function pnjSeleccionado(): Pnj | null {
  const c = canvas?.tokens?.controlled ?? [];
  if (c.length !== 1) return null;
  const tk = c[0];
  if (tk.document?.hidden) return null;
  const actor = tk.actor;
  let img: string = actor?.img ?? "";
  if (!img || img === MISTERIO) img = tk.document?.texture?.src || MISTERIO;
  return { nombre: tk.document?.name || actor?.name || "", img };
}

function avisar(aviso: Aviso) {
  game.socket.emit(SOCKET, aviso);
  recibir(aviso); // el socket no se lo devuelve a quien lo manda
}

function discordHabla(id: string, on: boolean) {
  if (on) hablanEnDiscord.add(id); else hablanEnDiscord.delete(id);
  const usuario = mapa()[id];
  if (!usuario) return;
  const u = game.users.get(usuario);
  if (!u) return;
  avisar({ usuario, on, pnj: on && u.isGM ? pnjSeleccionado() : null });
}

/** Une por el nombre a quien aún no está asignado: Discord = usuario o personaje de Foundry. */
async function asignarPorNombre() {
  const m = mapa();
  const asignados = new Set(Object.values(m));
  const nuevos: string[] = [];
  for (const mi of miembros) {
    if (m[mi.id]) continue;
    const n = normal(mi.nombre);
    const u = game.users.find((u: any) => !asignados.has(u.id) && (normal(u.name) === n || (u.character && normal(u.character.name) === n)));
    if (!u) continue;
    m[mi.id] = u.id;
    asignados.add(u.id);
    nuevos.push(`${mi.nombre} → ${u.name}`);
  }
  if (!nuevos.length) return;
  await game.settings.set(MOD, "mapa", m);
  ui.notifications.info(`Voces: asignado por el nombre ${nuevos.join(", ")}.`);
}

function mensajeDelBot(m: any) {
  switch (m?.t) {
    case "hola":
    case "miembros":
      miembros = Array.isArray(m.miembros) ? m.miembros : [];
      canal = m.canal ?? null;
      if (m.t === "hola") {
        ui.notifications.info(canal ? `Voces: escuchando quién habla en «${canal.nombre}».` : "Voces: bot conectado, pero aún no está en ningún canal de voz.");
        for (const id of m.hablando ?? []) discordHabla(id, true);
      }
      asignarPorNombre();
      break;
    case "habla":
      discordHabla(String(m.id), !!m.on);
      break;
  }
}

function soltarTodos() {
  for (const id of [...hablanEnDiscord]) discordHabla(id, false);
}

function desconectar() {
  clearTimeout(reintento);
  reintento = undefined;
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  conectado = false;
  soltarTodos();
}

function conectar() {
  if (!soyPuente()) { desconectar(); return; }
  if (ws) return;
  clearTimeout(reintento);
  const url = String(ajuste("direccion") ?? "").trim();
  if (!url) return;
  try {
    ws = new WebSocket(url);
  } catch (e) {
    log("Dirección del bot no válida:", url, e);
    return;
  }
  ws.onopen = () => { conectado = true; log("Conectado al bot de voces en", url); };
  ws.onmessage = (e) => { try { mensajeDelBot(JSON.parse(String(e.data))); } catch (err) { log("Mensaje raro del bot", err); } };
  ws.onerror = () => { /* lo cuenta onclose */ };
  ws.onclose = () => {
    if (conectado) ui.notifications.warn("Voces: se ha perdido el bot de voces. Reintento cada 5 s.");
    else if (!avisadoRedLocal && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
      // Chrome y Brave no dejan que una página de internet hable con localhost sin
      // permiso («acceso a la red local»). Desde el PC de Foundry, por localhost, no pregunta.
      avisadoRedLocal = true;
      ui.notifications.warn(`Voces: no llego al bot (${url}). Si está abierto, el navegador lo bloquea: permite el «acceso a la red local» a esta página (el icono a la izquierda de la dirección) o entra en Foundry por http://localhost:${location.port || 30000}.`, { permanent: true });
    }
    ws = null;
    conectado = false;
    canal = null;
    miembros = [];
    soltarTodos();
    reintento = setTimeout(conectar, 5000);
  };
}

/* ============================================= ventana «quién es quién» ==== */

function abrirMapa() {
  const m = mapa();
  const nombreDe = new Map(miembros.map((x) => [x.id, x.nombre]));
  // Los asignados que no están ahora en el canal también se ofrecen, por su id.
  for (const id of Object.keys(m)) if (!nombreDe.has(id)) nombreDe.set(id, `${id} (no está en el canal)`);
  const opciones = [...nombreDe.entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const filas = game.users.contents
    .map((u: any) => {
      const sel = Object.keys(m).find((id) => m[id] === u.id) ?? "";
      const ops = [`<option value="">— nadie —</option>`]
        .concat(opciones.map(([id, n]) => `<option value="${esc(id)}"${id === sel ? " selected" : ""}>${esc(n)}</option>`))
        .join("");
      const quien = u.isGM ? "máster: habla su PNJ" : (u.character?.name ?? "sin personaje");
      return `<tr><td><strong>${esc(u.name)}</strong><br><small>${esc(quien)}</small></td><td><select name="${esc(u.id)}">${ops}</select></td></tr>`;
    })
    .join("");
  const estado = !soyPuente()
    ? "Solo el máster activo está conectado al bot."
    : conectado
      ? (canal ? `Bot conectado, en «${canal.nombre}» con ${miembros.length} persona(s).` : "Bot conectado, fuera de los canales de voz.")
      : `Bot desconectado (${ajuste("direccion")}). Sin él solo se ven los ya asignados.`;
  const content = `<div class="hv-mapa"><p class="hv-estado">${esc(estado)}</p><table>${filas}</table></div>`;
  const guardar = async (raiz: ParentNode) => {
    const nuevo: Record<string, string> = {};
    raiz.querySelectorAll<HTMLSelectElement>(".hv-mapa select").forEach((s) => { if (s.value) nuevo[s.value] = s.name; });
    await game.settings.set(MOD, "mapa", nuevo);
    ui.notifications.info("Voces: guardado.");
  };
  // DialogV2 (v12 y v13); el Dialog de antes, que en v13 está obsoleto, solo si no lo hay.
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2) {
    DialogV2.wait({
      window: { title: "Voces · quién es quién en Discord", icon: "fas fa-headset" },
      position: { width: 520 },
      content,
      rejectClose: false,
      buttons: [
        { action: "guardar", label: "Guardar", icon: "fas fa-save", default: true, callback: (_e: Event, boton: HTMLButtonElement) => guardar(boton.form ?? document) },
        { action: "cancelar", label: "Cancelar", icon: "fas fa-times" },
      ],
    }).catch((e: unknown) => log("Diálogo de quién es quién:", e));
    return;
  }
  new Dialog({
    title: "Voces · quién es quién en Discord",
    content,
    buttons: {
      guardar: {
        icon: '<i class="fas fa-save"></i>',
        label: "Guardar",
        callback: (html: any) => guardar(html?.[0] ?? html),
      },
      cancelar: { icon: '<i class="fas fa-times"></i>', label: "Cancelar" },
    },
    default: "guardar",
  }).render(true);
}

/* ============================================================= arranque === */

Hooks.once("init", () => {
  const r = (k: string, o: Record<string, unknown>) => game.settings.register(MOD, k, o);
  r("mapa", { scope: "world", config: false, type: Object, default: {} });
  // El menú tiene que ser una aplicación: FormApplication en v12 (no admite otra) y ApplicationV2 en v13
  // (FormApplication está obsoleta y avisa). No pinta nada: abre el diálogo.
  const AppV2 = foundry.applications?.api?.ApplicationV2;
  const Base = Number(game.release?.generation) >= 13 && AppV2 ? AppV2 : FormApplication;
  class MenuMapa extends Base {
    render() { abrirMapa(); return this; }
  }
  game.settings.registerMenu(MOD, "menuMapa", {
    name: "Quién es quién en Discord",
    label: "Asignar",
    hint: "Qué persona del canal de voz es cada usuario de Foundry. Los que se llamen igual se asignan solos.",
    icon: "fas fa-headset",
    type: MenuMapa,
    restricted: true,
  });
  r("camara", {
    name: "Enseñar mi cámara cuando hable",
    hint: "Necesita la cámara activada en Configurar audio/vídeo. Si no, cuando hables sale el retrato de tu personaje.",
    scope: "client", config: true, type: Boolean, default: false,
    onChange: (v: boolean) => game.user?.setFlag(MOD, "camara", !!v),
  });
  r("alto", {
    name: "Tamaño de los aros",
    hint: "Alto en píxeles, solo en esta pantalla.",
    scope: "client", config: true, type: Number, default: 200,
    range: { min: 120, max: 400, step: 10 },
    onChange: () => aplicarAjustesVisuales(),
  });
  r("maximo", {
    name: "Aros a la vez",
    hint: "Si hablan más, se va quien lleve más rato callado.",
    scope: "world", config: true, type: Number, default: 3,
    range: { min: 1, max: 6, step: 1 },
    onChange: () => aplicarAjustesVisuales(),
  });
  r("espera", {
    name: "Segundos en pantalla tras callarse",
    scope: "world", config: true, type: Number, default: 3,
    range: { min: 0, max: 10, step: 0.5 },
  });
  r("retraso", {
    name: "Milisegundos hablando antes de salir",
    hint: "Para que una tos o un «mmm» no saquen a nadie.",
    scope: "world", config: true, type: Number, default: 250,
    range: { min: 0, max: 1500, step: 50 },
  });
  r("marco", {
    name: "Marco del aro (imagen)",
    hint: "Opcional: un PNG con el centro transparente que se pone encima del aro, por ejemplo el del anillo de los tokens. Vacío: aro dorado.",
    scope: "world", config: true, type: String, default: "", filePicker: "image",
  });
  r("ocultarCamaras", {
    name: "Ocultar las cámaras de Foundry",
    hint: "Las cámaras salen solo en el aro, cuando se habla.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => aplicarAjustesVisuales(),
  });
  r("direccion", {
    name: "Dirección del bot de voces (solo el máster)",
    hint: "Donde escucha el bot, en el PC del máster. Normalmente ws://localhost:30333.",
    scope: "client", config: true, type: String, default: "ws://localhost:30333",
    onChange: () => { desconectar(); conectar(); },
  });
});

Hooks.once("ready", async () => {
  montar();
  game.socket.on(SOCKET, recibir);

  // La preferencia de cámara la tienen que ver los demás: va en una marca del usuario.
  const cam = !!ajuste("camara");
  if (!game.user.isGM && (game.user.flags?.[MOD]?.camara ?? false) !== cam) await game.user.setFlag(MOD, "camara", cam);
  if (cam && !game.user.isGM && !window.isSecureContext) {
    ui.notifications.warn("Voces: este Foundry no va por HTTPS y el navegador no deja usar la cámara. Saldrá el retrato de tu personaje.");
  }

  if (game.user.isGM) {
    // Con el micro de Foundry activo, los demás oirían a todos dos veces (Discord y Foundry).
    let modo = 0;
    try { modo = Number(game.settings.get("core", "rtcWorldSettings")?.mode ?? 0); } catch { /* sin A/V */ }
    if (modo & 1) ui.notifications.warn("Voces: el audio/vídeo de Foundry tiene el sonido activado. Ponlo en «Solo vídeo» (Configurar audio/vídeo): el sonido va por Discord.", { permanent: true });
  }
  conectar();
});

Hooks.on("collapseSidebar", () => { colocar(); setTimeout(colocar, 400); });
window.addEventListener("resize", () => colocar());
// Entra o sale un máster: el puente pasa al GM activo.
Hooks.on("userConnected", () => conectar());
