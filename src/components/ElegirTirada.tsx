import { signo, type Modo, type OpcionTirada } from "../lib/tiradas";

export type Eleccion = { que: string; modo: Modo; extra: string };
export const sinTirada: Eleccion = { que: "", modo: "d20", extra: "" };
export const extraNum = (e: Eleccion) => {
  const n = Number(e.extra.replace("−", "-").replace(",", "."));
  return Number.isFinite(n) ? Math.max(-50, Math.min(50, Math.round(n))) : 0;
};

/** Qué se tira (con el bonificador de la ficha), tomar 10/20 y los modificadores de la situación.
    Solo elige: el dado lo tira el servidor. */
export function ElegirTirada({ opciones, valor, cambiar, obligatoria, solo }: {
  opciones: OpcionTirada[];
  valor: Eleccion;
  cambiar: (e: Eleccion) => void;
  obligatoria?: boolean;
  solo?: string; // solo esta habilidad y sus copias ("artesania")
}) {
  const lista = solo ? opciones.filter((o) => o.que === `hab:${solo}` || o.que.startsWith(`hab:${solo}-`)) : opciones;
  const grupos = [...new Set(lista.map((o) => o.grupo))];
  const elegida = lista.find((o) => o.que === valor.que);
  const extra = extraNum(valor);

  return (
    <div className="elegir-tirada">
      <label className="elegir-que">
        <span className="etiqueta">Tirada</span>
        <select className="campo" value={valor.que} onChange={(e) => {
          const o = lista.find((x) => x.que === e.target.value);
          cambiar({ ...valor, que: e.target.value, modo: o?.tomar ? valor.modo : "d20" });
        }}>
          <option value="">{obligatoria ? "Elige qué tiras…" : "Sin tirada"}</option>
          {grupos.map((g) => (
            <optgroup key={g} label={g}>
              {lista.filter((o) => o.grupo === g).map((o) => (
                <option key={o.que} value={o.que} disabled={o.bono === null}>
                  {o.nombre} {o.bono === null ? "(no puedes)" : signo(o.bono)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {elegida && (
        <>
          {elegida.tomar && (
            <label>
              <span className="etiqueta">Cómo</span>
              <select className="campo" value={valor.modo} onChange={(e) => cambiar({ ...valor, modo: e.target.value as Modo })}>
                <option value="d20">Tirar el d20</option>
                <option value="10">Tomar 10</option>
                <option value="20">Tomar 20</option>
              </select>
            </label>
          )}
          <label className="elegir-extra">
            <span className="etiqueta">Otros +/−</span>
            <input className="campo cifra" inputMode="numeric" placeholder="0" value={valor.extra} onChange={(e) => cambiar({ ...valor, extra: e.target.value.replace(/[^0-9+−-]/g, "") })} />
          </label>
          <p className="formula">
            {valor.modo === "d20" ? "d20" : valor.modo} {signo(elegida.bono ?? 0)}{extra ? ` ${signo(extra)}` : ""}
            <span className="nota"> · {valor.modo === "d20" ? "el dado lo tira la app al publicar" : `sale ${Number(valor.modo) + (elegida.bono ?? 0) + extra}`}</span>
          </p>
        </>
      )}
    </div>
  );
}
