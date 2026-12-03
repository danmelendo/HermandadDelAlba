/* Lo mínimo de Foundry (v12) que usa el módulo. Sin tipos oficiales: any a propósito. */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const game: any;
declare const Hooks: any;
declare const foundry: any;
declare const ui: any;
declare function fromUuidSync(uuid: string): any;
interface ImportMetaEnv { readonly VITE_SUPABASE_URL: string; readonly VITE_SUPABASE_ANON_KEY: string }
interface ImportMeta { readonly env: ImportMetaEnv }
