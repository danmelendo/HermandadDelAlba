import { defineConfig } from "vite";

/* El módulo de Foundry (foundry/src/main.ts) en un solo fichero ES, con el
   conversor de la app dentro. Va a dist/foundry/hermandad-sync/ después del
   build de la web (que vacía dist/). La URL y la clave pública de Supabase
   salen del .env o de las Variables del repo, como en la web. */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/foundry/hermandad-sync/scripts",
    emptyOutDir: true,
    minify: false,
    lib: { entry: "foundry/src/main.ts", formats: ["es"], fileName: () => "hermandad-sync.js" },
  },
});
