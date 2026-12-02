import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/* Base relativa: el mismo dist/ sirve en GitHub Pages bajo /HermandadDelAlba/
   y en local, sin tocar nada.
   Por eso el router usa hash (#/ruta): no depende de la ruta del servidor. */
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { outDir: "dist", chunkSizeWarningLimit: 1000 }, // un solo bundle a propósito: app pequeña, offline
  server: {
    host: true,         // accesible desde el móvil por la IP de la red local
    allowedHosts: true, // y desde túneles, para probar antes de empaquetar
  },
});
