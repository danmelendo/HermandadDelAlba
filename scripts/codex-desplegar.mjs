#!/usr/bin/env node
/* Despliega la Edge Function `codex` (las imágenes del Codex HDA que sube el
   módulo de Foundry). Sin JWT: la protege la clave del módulo.

     npm run codex:desplegar

   Necesita en .env SUPABASE_ACCESS_TOKEN y SUPABASE_PROJECT_REF. */
import { execFileSync } from "node:child_process";

const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env;
if (!token || !ref) throw new Error("Faltan SUPABASE_ACCESS_TOKEN o SUPABASE_PROJECT_REF en .env");
execFileSync("npx", ["--yes", "supabase@latest", "functions", "deploy", "codex", "--project-ref", ref, "--no-verify-jwt", "--use-api", "--yes"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, SUPABASE_ACCESS_TOKEN: token },
});
