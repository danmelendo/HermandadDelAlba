import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { miPetate, type ItemPetate } from "../lib/api";
import { monedas } from "../lib/formato";
import { nubeConfigurada } from "../lib/supabase";

/* El equipo del jugador: la bolsa (en monedas) y los objetos. Lo que va dentro
   de otro (la mochila y lo que lleva) se despliega debajo de su contenedor. */

/** nivel: tope por si alguien mete A en B y B en A (no debería pasar: el despacho no lo deja). */
function Objeto({ it, hijos, nivel = 0 }: { it: ItemPetate; hijos: (id: number) => ItemPetate[]; nivel?: number }) {
  const dentro = nivel < 4 ? hijos(it.id) : [];
  const linea = (
    <>
      <span className="entrada-nombre">{it.item}</span>
      {it.cantidad > 1 && <span className="cifra tenue-inline"> ×{it.cantidad}</span>}
      {it.notas && <span className="nota-objeto"> · {it.notas}</span>}
    </>
  );
  if (!dentro.length) return <li>{linea}</li>;
  return (
    <li className="contenedor">
      <details>
        <summary>
          {linea}
          <span className="contenedor-cuenta">{dentro.length} {dentro.length === 1 ? "cosa" : "cosas"}</span>
        </summary>
        <ul className="entradas contenido">
          {dentro.map((h) => <Objeto key={h.id} it={h} hijos={hijos} nivel={nivel + 1} />)}
        </ul>
      </details>
    </li>
  );
}

export function Petate() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId" });
  const petate = useQuery({
    queryKey: ["petate", jugadorId],
    queryFn: () => miPetate(jugadorId),
    enabled: nubeConfigurada,
    refetchInterval: 60_000,
  });

  if (!petate.data) return <p className="tenue-claro">{petate.error?.message ?? "Cargando…"}</p>;
  const { items } = petate.data;
  const ids = new Set(items.map((i) => i.id));
  // Suelto = sin contenedor, o con uno que no llega (por si acaso).
  const sueltos = items.filter((i) => i.dentro_de === null || !ids.has(i.dentro_de));
  const hijos = (id: number) => items.filter((i) => i.dentro_de === id);
  const m = monedas(petate.data.oro);

  return (
    <section className="pagina">
      <h2>Equipo</h2>
      <div className="bolsa" aria-label="Bolsa">
        <span className="moneda oro"><b>{m.po.toLocaleString("es-ES")}</b><span>PO</span></span>
        <span className="moneda plata"><b>{m.pp}</b><span>PP</span></span>
        <span className="moneda cobre"><b>{m.pc}</b><span>PC</span></span>
      </div>
      {items.length === 0 ? (
        <p className="hueco">No llevas nada más encima.</p>
      ) : (
        <ul className="entradas">
          {sueltos.map((it) => <Objeto key={it.id} it={it} hijos={hijos} />)}
        </ul>
      )}
    </section>
  );
}
