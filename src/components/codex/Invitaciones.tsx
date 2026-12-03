import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { misInvitaciones } from "../../lib/codex";
import { nubeConfigurada } from "../../lib/supabase";

/** «X te invita a leer…»: las lecturas compartidas del Codex a las que está invitado (mientras siguen vivas). */
export function InvitacionesLectura({ jugadorId }: { jugadorId: string }) {
  const { pathname } = useLocation();
  const inv = useQuery({ queryKey: ["invitaciones-lectura", jugadorId], queryFn: () => misInvitaciones(jugadorId), enabled: nubeConfigurada, refetchInterval: 20_000 });
  // Dentro de una lectura no hace falta el aviso.
  const fuera = (inv.data ?? []).filter((i) => !pathname.includes(`/lectura/${i.id}`));
  if (!fuera.length) return null;
  return (
    <>
      {fuera.map((i) => (
        <Link key={i.id} to="/j/$jugadorId/lectura/$lecturaId" params={{ jugadorId, lecturaId: i.id }} className="pagina invitacion-lectura">
          <span aria-hidden="true">📖</span>
          <span><b>{i.anfitrion}</b> te invita a leer <i>«{i.titulo}»</i></span>
          <span className="boton chico">Unirse</span>
        </Link>
      ))}
    </>
  );
}
