import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { listarJugadores } from "../lib/api";
import { guardarJugador, jugadorGuardado } from "../lib/jugador";
import { nubeConfigurada } from "../lib/supabase";
import { AvisoInstalar } from "../components/AvisoInstalar";
import { Emblema } from "../components/Emblema";
import { CabeceraEscena } from "../components/Escena";
import { ESCENAS } from "../lib/escenas";

/* Portada: la puerta de la sede. Solo los jugadores de la Hermandad. */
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
      <CabeceraEscena e={ESCENAS.mercado} foco="45% 40%" alto="portada" />
      <header className="cabecera inicio-cabecera">
        <Emblema tam={92} />
        <h1 className="logo">La Hermandad del Alba</h1>
        <p className="logo-sub">Gremio de aventureros</p>
      </header>

      <section className="tarjeta clavada">
        <h2>¿Quién llama a la puerta?</h2>
        {jugadores.isLoading && <p className="tenue">Cargando…</p>}
        {jugadores.error && <p className="error">No se ha podido conectar: {jugadores.error.message}</p>}
        {jugadores.isSuccess && activos.length === 0 && <p className="tenue">La sede está vacía: aún no se ha registrado nadie.</p>}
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
        <Link to="/master" className="enlace-tenue">Despacho del máster</Link>
      </footer>
    </main>
  );
}
