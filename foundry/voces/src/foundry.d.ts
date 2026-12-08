/* Lo mínimo de Foundry (v12 y v13) que usa el módulo de voces. Sin tipos oficiales: any a propósito. */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const game: any;
declare const Hooks: any;
declare const ui: any;
declare const canvas: any;
declare const foundry: any;
declare const Dialog: any;
declare const FormApplication: any;
declare module "*.css?inline" {
  const css: string;
  export default css;
}
