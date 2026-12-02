import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { listarJugadores } from "../lib/api";
import { guardarJugador, jugadorGuardado } from "../lib/jugador";
import { nubeConfigurada } from "../lib/supabase";
import { AvisoInstalar } from "../components/AvisoInstalar";

/* Portada: ¿quién eres? Solo los jugadores de la Hermandad. */
export function Inicio() {
  const navigate = useNavigate();
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: nubeConfigurada });

  // Si este móvil ya eligió jugador, directo a su ficha.
  useEffect(() => {
    const id = jugadorGuardado();
    if (id) navigate({ to: "/j/$jugadorId", params: { jugadorId: id }, replace: true });
  }, [navigate]);

  const activos = (jugadores.data ?? []).filter((j) => j.activo);

  return (
    <main className="pantalla">
      <header className="cabecera inicio-cabecera">
        <h1 className="logo">La Hermandad del Alba</h1>
      </header>

      <section className="tarjeta">
        <h2>¿Quién eres?</h2>
        {jugadores.isLoading && <p className="tenue">Cargando…</p>}
        {jugadores.error && <p className="error">No se ha podido conectar: {jugadores.error.message}</p>}
        {jugadores.isSuccess && activos.length === 0 && <p className="tenue">Todavía no hay nadie en la Hermandad.</p>}
        <div className="lista">
          {activos.map((j) => (
            <button
              key={j.id}
              className="boton grande"
              style={{ borderColor: j.color ?? undefined }}
              onClick={() => {
                guardarJugador(j.id);
                navigate({ to: "/j/$jugadorId", params: { jugadorId: j.id } });
              }}
            >
              {j.nombre}
            </button>
          ))}
        </div>
      </section>

      <AvisoInstalar />

      <footer className="pie">
        <Link to="/instalar" className="enlace-tenue">Instalar en el móvil</Link>
        <span className="pie-sep">·</span>
        <Link to="/master" className="enlace-tenue">Máster</Link>
      </footer>
    </main>
  );
}
