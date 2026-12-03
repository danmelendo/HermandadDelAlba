import { useEffect, useSyncExternalStore } from "react";

/* Música de ambiente. La pantalla que se está viendo pide la de su canal
   (usePedirMusica); el reproductor (components/Musica.tsx) vive en el
   Layout, así no se corta al abrir un hilo del mismo canal. Si suena o no lo
   decide cada uno, y se recuerda en este móvil. */

const CLAVE = "hermandad:musica";
let pedida: string | null = null;
let activa = (() => { try { return localStorage.getItem(CLAVE) === "si"; } catch { return false; } })();
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());
const suscribir = (f: () => void) => { oyentes.add(f); return () => oyentes.delete(f); };

export function usePedirMusica(url: string | null | undefined) {
  useEffect(() => {
    pedida = url ?? null;
    avisar();
    return () => { pedida = null; avisar(); };
  }, [url]);
}

export const useMusicaPedida = () => useSyncExternalStore(suscribir, () => pedida);
export const useMusicaActiva = () => useSyncExternalStore(suscribir, () => activa);
export function ponerMusicaActiva(si: boolean) {
  activa = si;
  try { localStorage.setItem(CLAVE, si ? "si" : "no"); } catch { /* sin almacenamiento */ }
  avisar();
}

/** El id de un vídeo de YouTube (youtu.be/…, youtube.com/watch?v=…, /embed/…), o null. */
export function idYoutube(url: string): string | null {
  const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(url);
  return m ? m[1] : null;
}
