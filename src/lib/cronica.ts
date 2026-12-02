/* Tipos de publicación de la crónica (campañas que juegan por escrito).
   El servidor (publicar) decide lo que pide máster: "siempre" y "nunca" mandan;
   en "opcional" decide la casilla del jugador. Charla y pensamiento no llevan
   tirada; una prueba, siempre (el dado lo tira el servidor). Discord usa los mismos prefijos
   ("accion: …", "comercio: …") en supabase/functions/discord. */

export type TipoPub =
  | "pensamiento" | "charla" | "accion" | "entre_pj" | "comercio" | "trueque"
  | "prueba" | "entrenamiento" | "artesania" | "profesion" | "investigar" | "narracion";

export type DefTipo = {
  id: TipoPub;
  nombre: string;
  pista: string;
  master: "siempre" | "opcional" | "nunca";
  conQuien?: boolean;           // pide destinatario (otro PJ)
  /** Tirada: obligatoria, opcional, o solo de una habilidad (y sus copias: Artesanía (Armería)…). */
  tirada?: "obligatoria" | "opcional" | { solo: string };
  soloMaster?: boolean;
};

export const TIPOS_PUB: DefTipo[] = [
  { id: "charla", nombre: "Charla", pista: "Lo que dice tu personaje, en voz alta.", master: "nunca" },
  { id: "pensamiento", nombre: "Pensamiento", pista: "Lo que piensa y no dice.", master: "nunca" },
  { id: "accion", nombre: "Acción", pista: "Lo que hace tu personaje.", master: "opcional", tirada: "opcional" },
  { id: "entre_pj", nombre: "Con otro personaje", pista: "Lo que haces con otro personaje del grupo.", master: "opcional", conQuien: true, tirada: "opcional" },
  { id: "comercio", nombre: "Comercio", pista: "Qué compras o vendes, a quién y por cuánto.", master: "siempre", tirada: "opcional" },
  { id: "trueque", nombre: "Trueque", pista: "Qué das y qué pides a cambio.", master: "siempre", conQuien: true, tirada: "opcional" },
  { id: "prueba", nombre: "Prueba / tirada", pista: "Qué intentas y para qué.", master: "siempre", tirada: "obligatoria" },
  { id: "entrenamiento", nombre: "Entrenamiento", pista: "Qué practicas, con quién y cuánto tiempo.", master: "siempre", tirada: "opcional" },
  { id: "artesania", nombre: "Artesanía", pista: "Qué fabricas, con qué materiales y cuánto tiempo.", master: "siempre", tirada: { solo: "artesania" } },
  { id: "profesion", nombre: "Profesión", pista: "En qué trabajas y dónde.", master: "siempre", tirada: { solo: "profesion" } },
  { id: "investigar", nombre: "Investigar", pista: "Qué quieres averiguar y a quién o dónde preguntas.", master: "siempre", tirada: "opcional" },
  { id: "narracion", nombre: "Narración", pista: "Lo que cuenta el máster.", master: "nunca", soloMaster: true },
];

export const defTipo = (t: string) => TIPOS_PUB.find((x) => x.id === t);
export const nombreTipoPub = (t: string) => defTipo(t)?.nombre ?? t;

export type Resultado = "exito" | "parcial" | "fallo" | "sin_tirada";
export const RESULTADOS: { id: Resultado; nombre: string }[] = [
  { id: "exito", nombre: "Éxito" },
  { id: "parcial", nombre: "Éxito parcial" },
  { id: "fallo", nombre: "Fallo" },
  { id: "sin_tirada", nombre: "Sin tirada" },
];
export const nombreResultado = (r: string | null) => RESULTADOS.find((x) => x.id === r)?.nombre ?? null;

export const ESTADOS_PUB: Record<string, string> = {
  pendiente: "Espera al máster",
  resuelta: "Resuelta",
  rechazada: "Rechazada",
};

export type EstadoMision = "abierta" | "en_curso" | "cumplida" | "fallida";
export const ESTADOS_MISION: Record<EstadoMision, string> = {
  abierta: "Abierta",
  en_curso: "En curso",
  cumplida: "Cumplida",
  fallida: "Fallida",
};
