import { useEffect, useRef, useState } from "react";
import { idYoutube, ponerMusicaActiva, useMusicaActiva, useMusicaPedida } from "../lib/musica";

/** Botón flotante de la música de ambiente del canal. Solo aparece si el canal tiene,
    y solo suena si quien mira la enciende. YouTube va en un reproductor pequeño. */
export function Musica() {
  const url = useMusicaPedida();
  const activa = useMusicaActiva();
  const audio = useRef<HTMLAudioElement>(null);
  const [volumen, setVolumen] = useState(() => { try { return Number(localStorage.getItem("hermandad:volumen") ?? "0.4"); } catch { return 0.4; } });
  useEffect(() => { if (audio.current) audio.current.volume = volumen; }, [volumen, url, activa]);
  if (!url) return null;
  const yt = idYoutube(url);
  return (
    <div className={`musica ${activa ? "sonando" : ""}`}>
      <button type="button" className="musica-boton" onClick={() => ponerMusicaActiva(!activa)} aria-pressed={activa} title={activa ? "Silenciar el ambiente" : "Poner la música de ambiente"}>
        {activa ? "🔊" : "🎵"}
      </button>
      {activa && !yt && (
        <>
          <audio ref={audio} src={url} autoPlay loop />
          <input
            className="musica-volumen"
            type="range" min={0} max={1} step={0.05} value={volumen} aria-label="Volumen"
            onChange={(e) => { const v = Number(e.target.value); setVolumen(v); try { localStorage.setItem("hermandad:volumen", String(v)); } catch { /* */ } }}
          />
        </>
      )}
      {activa && yt && (
        <iframe
          className="musica-yt"
          src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&loop=1&playlist=${yt}&controls=1`}
          title="Música de ambiente"
          allow="autoplay; encrypted-media"
        />
      )}
    </div>
  );
}
