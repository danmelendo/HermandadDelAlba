#!/usr/bin/env node
/* Enciende el puente con Discord. Se ejecuta una vez (y otra si cambias el token):

     npm run discord

   Necesita en .env (sin VITE_):
     DISCORD_TOKEN          el token del bot (Discord Developer Portal → Bot → Reset Token)
     SUPABASE_ACCESS_TOKEN  y SUPABASE_PROJECT_REF (los mismos de npm run sql)

   Hace tres cosas:
     1. despliega la Edge Function `discord` (sin JWT: se protege con su clave),
     2. le pone los secretos DISCORD_TOKEN y ROLEROS_CLAVE (clave nueva cada vez),
     3. guarda en Vault la URL de la función y esa clave, para que avisar_discord()
        (pg_cron cada minuto y los triggers) pueda llamarla.

   Para apagarlo: npm run sql -- -e "delete from vault.secrets where name like 'roleros_discord_%'" */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref, DISCORD_TOKEN: bot } = process.env;
if (!token || !ref) throw new Error("Faltan SUPABASE_ACCESS_TOKEN o SUPABASE_PROJECT_REF en .env");
if (!bot) throw new Error("Falta DISCORD_TOKEN en .env");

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

console.log("1/3 Desplegando la función discord…");
execFileSync("npx", ["--yes", "supabase@latest", "functions", "deploy", "discord", "--project-ref", ref, "--no-verify-jwt", "--use-api", "--yes"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, SUPABASE_ACCESS_TOKEN: token },
});

const clave = randomBytes(24).toString("hex");
console.log("2/3 Secretos de la función…");
await api("/secrets", [
  { name: "DISCORD_TOKEN", value: bot },
  { name: "ROLEROS_CLAVE", value: clave },
]);

console.log("3/3 Vault…");
const url = `https://${ref}.supabase.co/functions/v1/discord`;
const lit = (s) => `'${s.replace(/'/g, "''")}'`;
await api("/database/query", {
  query: `
    do $$
    declare r record;
    begin
      for r in select * from (values ('roleros_discord_url', ${lit(url)}), ('roleros_discord_clave', ${lit(clave)})) as x (nombre, valor) loop
        if exists (select 1 from vault.secrets where name = r.nombre) then
          perform vault.update_secret((select id from vault.secrets where name = r.nombre), r.valor);
        else
          perform vault.create_secret(r.valor, r.nombre);
        end if;
      end loop;
    end $$;
    select public.avisar_discord();`,
});

console.log("Hecho. En menos de un minuto la función crea los webhooks de los canales atados a Discord.");
