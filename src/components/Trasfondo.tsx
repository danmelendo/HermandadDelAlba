import { useQuery } from "@tanstack/react-query";
import { nubeConfigurada } from "../lib/supabase";
import { TextoDiscord } from "./TextoDiscord";

/* El trasfondo de la ficha: el formato de Discord y, además, imágenes. Una
   imagen es una línea sola `![pie](imagen:12)` (subida desde el despacho, en
   fichas_imagenes) o `![pie](https://…)` (de la biografía de Foundry). Solo
   aquí: en la crónica las imágenes de los jugadores pasan por el máster. */

const RE_IMAGEN = /^!\[([^\]]*)\]\((?:imagen:(\d+)|(https:\/\/[^\s)]+))\)$/;

type Parte = { texto: string } | { pie: string; id: number | null; url: string | null };

/** El texto en trozos: lo escrito, y cada imagen aparte. */
function partir(texto: string): Parte[] {
  const partes: Parte[] = [];
  let suelto: string[] = [];
  const cerrar = () => {
    const t = suelto.join("\n").trim();
    if (t) partes.push({ texto: t });
    suelto = [];
  };
  for (const linea of texto.split("\n")) {
    const m = RE_IMAGEN.exec(linea.trim());
    if (!m) { suelto.push(linea); continue; }
    cerrar();
    partes.push({ pie: m[1].trim(), id: m[2] ? Number(m[2]) : null, url: m[3] ?? null });
  }
  cerrar();
  return partes;
}

function Imagen({ pie, id, url, cargar }: { pie: string; id: number | null; url: string | null; cargar: (id: number) => Promise<string | null> }) {
  const subida = useQuery({ queryKey: ["imagen-ficha", id], queryFn: () => cargar(id!), enabled: nubeConfigurada && id !== null, staleTime: 30 * 60_000 });
  const src = url ?? subida.data;
  return (
    <figure className="trasfondo-imagen">
      {src ? <img src={src} alt={pie} loading="lazy" referrerPolicy="no-referrer" />
        : <span className="trasfondo-sin">{subida.isLoading ? "Cargando la imagen…" : "Imagen no disponible"}</span>}
      {pie && <figcaption>{pie}</figcaption>}
    </figure>
  );
}

/** capitular: la primera letra grande (si empieza por texto). */
export function TextoConImagenes({ texto, cargar, capitular }: { texto: string; cargar: (id: number) => Promise<string | null>; capitular?: boolean }) {
  const partes = partir(texto);
  return (
    <div className="trasfondo">
      {partes.map((p, i) => "texto" in p
        ? <TextoDiscord key={i} texto={p.texto} className={capitular && i === 0 ? "prosa" : undefined} />
        : <Imagen key={i} {...p} cargar={cargar} />)}
    </div>
  );
}
