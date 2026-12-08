import { useState } from "react";
import type { FichaDatos } from "../lib/api";
import { esObjeto, modificador } from "../lib/ficha";
import { CLASES, libroDeClase } from "../lib/reglas/clases";

/* Despacho: los libros de conjuros de la ficha (magia.libros), con los que el
   jugador prepara, lanza y descansa en su ficha. Los trae Foundry o los pone el
   asistente; aquí se añaden a mano (de la tabla de la clase, con el adicional
   por atributo) y se ajustan los espacios de cada nivel. Se guarda con la ficha. */

type Libro = Record<string, unknown> & { clase?: string; nombre?: string; modo?: string; lista?: boolean; espacios?: Record<string, unknown> };
const NIVELES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const CLAVES = ["primary", "secondary", "tertiary", "spelllike"];
const MODOS: [string, string][] = [["prepared", "Prepara"], ["spontaneous", "Espontáneo"], ["hybrid", "Prepara y lanza con espacios"]];
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : 0);

export default function MagiaMaster({ datos, poner, vinculada }: {
  datos: FichaDatos;
  poner: (ruta: string[], v: unknown) => void;
  vinculada: boolean;
}) {
  const magia = esObjeto(datos.magia) ? datos.magia : {};
  const libros = (esObjeto(magia.libros) ? magia.libros : {}) as Record<string, Libro>;
  const lanzadoras = CLASES.filter((c) => c.magia);
  const at = esObjeto(datos.atributos) ? datos.atributos : {};
  const [clase, setClase] = useState(() => lanzadoras.find((c) => String(datos.clase ?? "").includes(c.nombre))?.clave ?? lanzadoras[0].clave);
  const [nivel, setNivel] = useState(() => Math.max(1, Math.min(20, n(datos.nivel) || 1)));
  const [aviso, setAviso] = useState<string | null>(null);

  const ponerLibros = (l: Record<string, Libro>) => poner(["magia"], { ...magia, libros: l });
  const cambiar = (k: string, campo: string, v: unknown) => ponerLibros({ ...libros, [k]: { ...libros[k], [campo]: v } });
  const espacio = (k: string, nv: number, v: string) => {
    const e = { ...(esObjeto(libros[k].espacios) ? libros[k].espacios : {}) };
    const x = Math.max(0, Math.min(20, Number(v) || 0));
    if (x) e[nv] = x;
    else delete e[nv];
    cambiar(k, "espacios", e);
  };
  const anadir = () => {
    setAviso(null);
    const c = lanzadoras.find((x) => x.clave === clase)!;
    const libro = libroDeClase(c, nivel, modificador(at[c.magia!.atributo]) ?? 0);
    if (!libro) return setAviso(`A nivel ${nivel}, ${c.nombre.toLowerCase()} aún no lanza conjuros.`);
    const k = CLAVES.find((x) => !(x in libros));
    if (!k) return setAviso("Ya hay cuatro libros.");
    ponerLibros({ ...libros, [k]: libro });
  };

  return (
    <div className="magia-master">
      <h3>Conjuros por día</h3>
      <p className="nota">
        Con un libro de conjuros, el jugador prepara, lanza y descansa en su ficha.
        {vinculada && " Esta ficha va con Foundry: al subirla, Foundry pone los suyos."}
      </p>
      {Object.entries(libros).map(([k, l]) => (
        <div key={k} className="libro-master">
          <div className="fila">
            <b>{l.nombre || k}</b>
            <span className="tenue-inline">{l.clase}</span>
            <button type="button" className="boton chico secundario derecha" onClick={() => {
              if (!confirm(`¿Quitar el libro de conjuros de ${l.nombre || k}? Los conjuros se quedan en la ficha.`)) return;
              const { [k]: _fuera, ...resto } = libros;
              ponerLibros(resto);
            }}>Quitar</button>
          </div>
          <div className="fila">
            <select className="campo" aria-label="Cómo lanza" value={l.modo ?? "prepared"} onChange={(e) => cambiar(k, "modo", e.target.value)}>
              {MODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
            <label className="casilla-linea">
              <input type="checkbox" checked={!!l.lista} onChange={(e) => cambiar(k, "lista", e.target.checked)} />
              Elige de toda la lista de su clase
            </label>
          </div>
          <div className="espacios-master" role="group" aria-label="Espacios por nivel de conjuro">
            {NIVELES.map((nv) => (
              <label key={nv}>
                <span>{nv}</span>
                <input className="campo" type="number" min={0} max={20} inputMode="numeric" value={n(l.espacios?.[nv]) || ""} onChange={(e) => espacio(k, nv, e.target.value)} />
              </label>
            ))}
          </div>
        </div>
      ))}
      <div className="fila nuevo-libro">
        <select className="campo" aria-label="Clase" value={clase} onChange={(e) => setClase(e.target.value)}>
          {lanzadoras.map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}
        </select>
        <label className="tenue-inline">
          nivel <input className="campo nivel" type="number" min={1} max={20} value={nivel} onChange={(e) => setNivel(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
        </label>
        <button type="button" className="boton chico secundario" onClick={anadir}>+ Libro</button>
      </div>
      {aviso && <p className="error">{aviso}</p>}
    </div>
  );
}
