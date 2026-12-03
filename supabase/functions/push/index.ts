// =============================================================================
// La Hermandad del Alba · notificaciones push (Supabase Edge Function, Deno)
//
// La llaman avisar_push() (triggers y pg_cron) con la cabecera x-roleros-clave.
// Coge los avisos sin mandar de `avisos_push` y los manda por Web Push a las
// suscripciones de cada jugador (o del máster de la campaña). Las suscripciones
// que ya no existen (404/410) se borran.
//
// Secretos: PUSH_CLAVE, VAPID_PUBLIC, VAPID_PRIVATE (npm run push).
// =============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CLAVE = Deno.env.get("PUSH_CLAVE") ?? ""; // propia: los secretos son de todo el proyecto (Discord usa ROLEROS_CLAVE)
const PUBLICA = Deno.env.get("VAPID_PUBLIC") ?? "";
const PRIVADA = Deno.env.get("VAPID_PRIVATE") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

/** El texto sin las marcas de Discord (**, *, __, ~~, ||, >, #…): el aviso es texto plano. Lo del spoiler no se enseña. */
const sinFormato = (t: string) =>
  t.replace(/\|\|[\s\S]+?\|\|/g, "▒▒▒")
    .replace(/```\w*\n?/g, "")
    .replace(/^(#{1,3} |-# |>>> |> |\s*[-*] )/gm, "")
    .replace(/(\*\*\*|\*\*|__|~~|`)/g, "")
    .replace(/(^|\s)[*_](?=\S)|(?<=\S)[*_](?=\s|$)/g, "$1")
    .replace(/\\([\\*_~`|>#-])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

type Aviso = { id: number; campana_id: string; jugador_id: string | null; al_master: boolean; titulo: string; cuerpo: string | null; url: string | null };
type Sus = { id: number; endpoint: string; p256dh: string; auth: string };

Deno.serve(async (req) => {
  if (!CLAVE || req.headers.get("x-roleros-clave") !== CLAVE) return new Response("No", { status: 401 });
  if (!PUBLICA || !PRIVADA) return Response.json({ ok: false, motivo: "Faltan las claves VAPID" });
  webpush.setVapidDetails("https://danmelendo.github.io/HermandadDelAlba/", PUBLICA, PRIVADA);

  // Se marcan como enviados ANTES de mandar: si dos pasadas coinciden, ninguna repite.
  const { data: pend } = await db.from("avisos_push").select("id").is("enviado_at", null).order("id").limit(50);
  const ids = (pend ?? []).map((a) => a.id);
  if (!ids.length) return Response.json({ ok: true, enviados: 0 });
  const { data: avisos } = await db.from("avisos_push").update({ enviado_at: new Date().toISOString() })
    .in("id", ids).is("enviado_at", null).select("*");

  let enviados = 0, caducadas = 0;
  for (const a of (avisos ?? []) as Aviso[]) {
    let q = db.from("suscripciones_push").select("id, endpoint, p256dh, auth").eq("campana_id", a.campana_id);
    q = a.al_master ? q.not("master_user", "is", null) : q.eq("jugador_id", a.jugador_id);
    const { data: subs } = await q;
    for (const s of (subs ?? []) as Sus[]) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ titulo: a.titulo, cuerpo: a.cuerpo && sinFormato(a.cuerpo), url: a.url }),
          { TTL: 60 * 60 * 24 },
        );
        enviados++;
      } catch (e) {
        const codigo = (e as { statusCode?: number }).statusCode;
        if (codigo === 404 || codigo === 410) {
          await db.from("suscripciones_push").delete().eq("id", s.id);
          caducadas++;
        }
      }
    }
  }
  return Response.json({ ok: true, avisos: avisos?.length ?? 0, enviados, caducadas });
});
