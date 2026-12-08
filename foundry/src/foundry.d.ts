/* Lo mínimo de Foundry (v12 y v13) que usa el módulo. Sin tipos oficiales: any a propósito. */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const game: any;
declare const Hooks: any;
declare const foundry: any;
declare const ui: any;
declare const CONST: any;
declare function fromUuidSync(uuid: string): any;
declare function fromUuid(uuid: string): Promise<any>;
interface ImportMetaEnv { readonly VITE_SUPABASE_URL: string; readonly VITE_SUPABASE_ANON_KEY: string }
interface ImportMeta { readonly env: ImportMetaEnv }
