import { defineConfig } from "vite";

/* El módulo de voces de Foundry (foundry/voces/src/main.ts) en un solo fichero
   ES, con su CSS dentro. Va a dist/foundry/hermandad-voces/. No usa Supabase. */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/foundry/hermandad-voces/scripts",
    emptyOutDir: true,
    minify: false,
    lib: { entry: "foundry/voces/src/main.ts", formats: ["es"], fileName: () => "hermandad-voces.js" },
  },
});
