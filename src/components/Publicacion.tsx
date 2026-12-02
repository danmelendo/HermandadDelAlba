import type { ReactNode } from "react";
import type { Publicacion } from "../lib/api";
import { ESTADOS_PUB, nombreResultado, nombreTipoPub } from "../lib/cronica";
import { haceCuanto, oroConSigno } from "../lib/formato";
import { cuenta, cuentaDados, sugerir } from "../lib/tiradas";

/** Una publicación de la crónica. La usan el jugador y el máster (con `pie` distinto). */
export function TarjetaPublicacion({ p, pie }: { p: Publicacion; pie?: ReactNode }) {
  const narracion = p.tipo === "narracion" || p.origen === "master";
  return (
    <article className={`pagina pub pub-${p.tipo} ${narracion ? "pub-master" : ""}`} style={{ borderLeftColor: p.color ?? undefined }}>
      <div className="pub-cabeza">
        <span className="pub-autor" style={{ color: p.color ?? undefined }}>{p.autor}</span>
        <span className="etiqueta pub-meta">
          {nombreTipoPub(p.tipo)}
          {p.destinatario_nombre && <> · con {p.destinatario_nombre}</>}
          {" · "}{haceCuanto(p.created_at)}
          {p.origen === "discord" && <> · Discord</>}
          {p.privado && <> · solo el máster</>}
        </span>
        {p.estado !== "libre" && <span className={`sello ${p.estado}`}>{ESTADOS_PUB[p.estado]}</span>}
      </div>
      {p.dados && p.tirada !== null && (
        <p className="dados">
          <span className="dados-que">🎲 {p.habilidad}</span>
          <span className="dados-cuenta">{cuentaDados(p.dados, p.extra)} =</span>
          <b className="dados-total">{p.tirada}</b>
        </p>
      )}
      {p.dado !== null && p.bono !== null && (
        <p className={`dados ${p.modo === "d20" && p.dado === 20 ? "natural-20" : ""} ${p.modo === "d20" && p.dado === 1 ? "natural-1" : ""}`}>
          <span className="dados-que">🎲 {p.habilidad}</span>
          <span className="dados-cuenta">{cuenta(p.dado, p.bono, p.extra, p.modo)} =</span>
          <b className="dados-total">{p.tirada}</b>
          {p.cd !== null && (
            <span className={`dados-cd ${sugerir(p.tirada, p.cd, p.que, p.dado, p.modo) === "exito" ? "gana" : "pierde"}`}>CD {p.cd}</span>
          )}
        </p>
      )}
      <p className="pub-texto">{p.texto}</p>
      {(p.respuesta_dm || p.resultado) && (
        <blockquote className="respuesta-dm">
          <span className="etiqueta">El máster{p.resultado && ` · ${nombreResultado(p.resultado)}`}</span>
          {p.respuesta_dm}
        </blockquote>
      )}
      {p.efectos.length > 0 && (
        <ul className="efectos-lista">
          {p.efectos.map((e) => (
            <li key={e.jugador}>
              <b>{e.nombre}</b>
              {e.oro ? <span className={e.oro > 0 ? "gana" : "pierde"}> {oroConSigno(e.oro)}</span> : null}
              {e.recibe.length > 0 && (
                <span className="gana">
                  {" "}+ {e.recibe.map((r) => `${r.item}${r.cantidad > 1 ? ` ×${r.cantidad}` : ""}${r.de ? ` (de ${r.de})` : ""}`).join(", ")}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {pie}
    </article>
  );
}
