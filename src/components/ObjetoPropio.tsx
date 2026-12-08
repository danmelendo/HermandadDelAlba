import { useState } from "react";
import type { ItemInventario, ItemPetate } from "../lib/api";
import { GRUPOS, limpiarBonos, MAX_BONOS, MAX_VALOR, OBJETIVOS, textoBono, TIPOS, type Bono } from "../lib/bonos";
import { CampoTexto, TextoDiscord } from "./TextoDiscord";

/* Objetos de la casa: la descripción y los bonos que les pone el máster
   («+1 de mejora a Carisma»). El jugador los ve en su equipo; el despacho los
   edita. La app no los suma a la ficha: con Foundry, van al objeto como
   cambios de pf1 (módulo 1.5.0) y la ficha vuelve con los totales. */

/** Los bonos, en fila: «+1 de mejora a Carisma». */
export function ListaBonos({ bonos }: { bonos: Bono[] }) {
  if (!bonos.length) return null;
  return (
    <ul className="bonos">
      {bonos.map((b, i) => <li key={i} className="bono">{textoBono(b)}</li>)}
    </ul>
  );
}

/** Lo que tiene un objeto además del nombre (para el equipo del jugador); null si nada. */
export function DetalleObjeto({ it }: { it: Pick<ItemPetate, "descripcion" | "bonos"> }) {
  const bonos = limpiarBonos(it.bonos);
  const desc = it.descripcion?.trim();
  if (!bonos.length && !desc) return null;
  return (
    <div className="objeto-detalle">
      <ListaBonos bonos={bonos} />
      {desc && <TextoDiscord texto={desc} />}
    </div>
  );
}

export const tieneDetalle = (it: Pick<ItemPetate, "descripcion" | "bonos">) => !!it.descripcion?.trim() || limpiarBonos(it.bonos).length > 0;

type Fila = { a: string; tipo: string; valor: string };
const NUEVO: Fila = { a: "car", tipo: "mejora", valor: "1" };
const comoFila = (b: Bono): Fila => ({ a: b.a, tipo: b.tipo, valor: String(b.valor) });
const valorDe = (s: string) => (/^[+-]?\d{1,3}$/.test(s.trim()) ? Number(s.trim()) : NaN);
const filaValida = (f: Fila) => { const v = valorDe(f.valor); return Number.isInteger(v) && v !== 0 && Math.abs(v) <= MAX_VALOR; };

/** El editor del despacho: descripción y bonos de un objeto. Guarda las dos cosas a la vez. */
export function EditarObjeto({ it, ocupado, onGuardar, onCerrar }: {
  it: ItemInventario;
  ocupado: boolean;
  onGuardar: (c: { descripcion: string | null; bonos: Bono[] }) => void;
  onCerrar: () => void;
}) {
  const [desc, setDesc] = useState(it.descripcion ?? "");
  const [filas, setFilas] = useState<Fila[]>(() => limpiarBonos(it.bonos).map(comoFila));
  const validas = filas.every(filaValida);
  const bonos: Bono[] = validas ? filas.map((f) => ({ a: f.a, tipo: f.tipo, valor: valorDe(f.valor) })) : [];
  const descNueva = desc.trim() ? desc.trim() : null;
  const cambiado = descNueva !== (it.descripcion?.trim() || null) || JSON.stringify(bonos) !== JSON.stringify(limpiarBonos(it.bonos));
  const poner = (i: number, c: Partial<Fila>) => setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, ...c } : f)));

  const equipado = /^equipad[oa]\b/i.test(it.notas ?? "");
  const enFoundry = !!it.foundry_item_id && !it.foundry_item_id.startsWith("json-");

  return (
    <div className="objeto-editor">
      <CampoTexto etiqueta="Descripción" valor={desc} cambiar={setDesc} rows={3} placeholder="Qué es, de dónde sale, qué hace…" />
      <div className="bonos-editor">
        <span className="etiqueta">Bonos</span>
        {filas.map((f, i) => (
          <div className="bono-fila" key={i}>
            <select className="campo" aria-label={`Bono ${i + 1}: a qué`} value={f.a} onChange={(e) => poner(i, { a: e.target.value })}>
              {GRUPOS.map((g) => (
                <optgroup key={g} label={g}>
                  {OBJETIVOS.filter((o) => o.grupo === g).map((o) => <option key={o.clave} value={o.clave}>{o.nombre}</option>)}
                </optgroup>
              ))}
            </select>
            <select className="campo" aria-label={`Bono ${i + 1}: tipo`} value={f.tipo} onChange={(e) => poner(i, { tipo: e.target.value })}>
              {TIPOS.map((t) => <option key={t.clave} value={t.clave}>{t.nombre}</option>)}
            </select>
            <input className={`campo cifra${filaValida(f) ? "" : " mal"}`} inputMode="numeric" aria-label={`Bono ${i + 1}: valor`} value={f.valor}
              onChange={(e) => poner(i, { valor: e.target.value.replace(/[^\d+-]/g, "").slice(0, 4) })} />
            <button type="button" className="quitar" title="Quitar este bono" onClick={() => setFilas((fs) => fs.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        {filas.length < MAX_BONOS && (
          <button type="button" className="boton chico secundario" onClick={() => setFilas((fs) => [...fs, NUEVO])}>+ Bono</button>
        )}
        {!validas && <p className="error">Cada bono necesita un número entero distinto de 0 (de −{MAX_VALOR} a +{MAX_VALOR}).</p>}
        {validas && bonos.length > 0 && <ListaBonos bonos={bonos} />}
      </div>
      <p className="nota">
        {enFoundry
          ? <>La app no los suma a la ficha: van a Foundry como cambios del objeto y cuentan mientras lo lleve equipado ({equipado ? "ahora lo está" : "ahora no lo está"}). La ficha vuelve con los totales.</>
          : <>Este objeto no está en Foundry: la app no suma los bonos a la ficha, así que súmalos a mano. Si el personaje va con Foundry, se pondrán allí en cuanto llegue el objeto.</>}
      </p>
      <div className="objeto-editor-botones">
        <button type="button" className="boton chico" disabled={!cambiado || !validas || ocupado}
          onClick={() => onGuardar({ descripcion: descNueva, bonos })}>Guardar</button>
        <button type="button" className="boton chico secundario" onClick={onCerrar}>{cambiado ? "Descartar" : "Cerrar"}</button>
      </div>
    </div>
  );
}
