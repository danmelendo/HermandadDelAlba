#!/usr/bin/env node
/* Enciende las notificaciones push. Una vez (y otra si cambian las claves):

     npm run push

   Necesita en .env: VAPID_PUBLIC y VAPID_PRIVATE (npx web-push generate-vapid-keys),
   SUPABASE_ACCESS_TOKEN y SUPABASE_PROJECT_REF. La pública va también en src/lib/push.ts.

   1. despliega la Edge Function `push` (sin JWT: se protege con su clave),
   2. le pone sus secretos (PUSH_CLAVE nueva cada vez y las claves VAPID),
   3. guarda en Vault la URL y la clave que usa avisar_push(). */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref, VAPID_PUBLIC: publica, VAPID_PRIVATE: privada } = process.env;
if (!token || !ref) throw new Error("Faltan SUPABASE_ACCESS_TOKEN o SUPABASE_PROJECT_REF en .env");
if (!publica || !privada) throw new Error("Faltan VAPID_PUBLIC o VAPID_PRIVATE en .env");

const api = async (ruta, cuerpo) => {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}${ruta}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${ruta}: ${txt}`);
  return txt ? JSON.parse(txt) : null;
};

console.log("1/3 Desplegando la función push…");
execFileSync("npx", ["--yes", "supabase@latest", "functions", "deploy", "push", "--project-ref", ref, "--no-verify-jwt", "--use-api", "--yes"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, SUPABASE_ACCESS_TOKEN: token },
});

const clave = randomBytes(24).toString("hex");
console.log("2/3 Secretos de la función…");
await api("/secrets", [
  { name: "PUSH_CLAVE", value: clave },
  { name: "VAPID_PUBLIC", value: publica },
  { name: "VAPID_PRIVATE", value: privada },
]);

console.log("3/3 Vault…");
const url = `https://${ref}.supabase.co/functions/v1/push`;
const lit = (s) => `'${s.replace(/'/g, "''")}'`;
await api("/database/query", {
  query: `
    do $$
    declare r record;
    begin
      for r in select * from (values ('roleros_push_url', ${lit(url)}), ('roleros_push_clave', ${lit(clave)})) as x (nombre, valor) loop
        if exists (select 1 from vault.secrets where name = r.nombre) then
          perform vault.update_secret((select id from vault.secrets where name = r.nombre), r.valor);
        else
          perform vault.create_secret(r.valor, r.nombre);
        end if;
      end loop;
    end $$;`,
});
console.log("Hecho.");
