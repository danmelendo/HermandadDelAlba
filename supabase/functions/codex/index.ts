// =============================================================================
// La Hermandad del Alba · imágenes del Codex HDA (Supabase Edge Function, Deno)
//
// La llama el módulo hermandad-sync desde el navegador del máster, con la clave
// del módulo: sube una imagen del Codex (ya en WebP) al bucket público «codex» y
// apunta en codex_recursos qué ruta de Foundry es.
//
//   POST { clave, ruta, etag, ancho, alto, tipo, datos (base64) } → { url }
//
// El nombre del archivo es el hash del contenido: impredecible, y si cambia la
// imagen cambia la URL (nada de cachés viejas). Sin JWT (--no-verify-jwt): la
// protege la clave del módulo. Solo la del Foundry principal de la campaña
// (foundry_principal): los de otros másteres solo suben personajes.
// =============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const BUCKET = "codex";
const TIPOS: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "video/webm": "webm", "video/mp4": "mp4" };
const MAXIMO = 12 * 1024 * 1024;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

let bucketListo: Promise<unknown> | null = null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return responder({ error: "Solo POST" }, 405);
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return responder({ error: "JSON no válido" }, 400);
  }
  const { data: campana, error } = await db.rpc("foundry_principal", { p_clave: String(b.clave ?? "") });
  if (error || !campana) return responder({ error: error?.message ?? "Clave no válida" }, 401);

  const ruta = String(b.ruta ?? "");
  const tipo = String(b.tipo ?? "");
  if (!ruta || ruta.length > 500) return responder({ error: "Ruta no válida" }, 400);
  if (!TIPOS[tipo]) return responder({ error: "Tipo no admitido" }, 400);
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(String(b.datos ?? "")), (c) => c.charCodeAt(0));
  } catch {
    return responder({ error: "Datos no válidos" }, 400);
  }
  if (!bytes.length || bytes.length > MAXIMO) return responder({ error: "Archivo vacío o demasiado grande" }, 400);

  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 16))
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  const nombre = `${campana}/${hash}.${TIPOS[tipo]}`;
  bucketListo ??= db.storage.createBucket(BUCKET, { public: true }).catch(() => null);
  await bucketListo;
  const { error: e2 } = await db.storage.from(BUCKET).upload(nombre, bytes, { contentType: tipo, upsert: false, cacheControl: "31536000" });
  if (e2 && !/exist|duplicate/i.test(e2.message)) return responder({ error: e2.message }, 500);
  const url = db.storage.from(BUCKET).getPublicUrl(nombre).data.publicUrl;

  const entero = (x: unknown) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x)) : null);
  const { error: e3 } = await db.from("codex_recursos").upsert({
    campana_id: campana, ruta, url, etag: b.etag ? String(b.etag).slice(0, 200) : null,
    ancho: entero(b.ancho), alto: entero(b.alto), updated_at: new Date().toISOString(),
  });
  if (e3) return responder({ error: e3.message }, 500);
  return responder({ url });
});
