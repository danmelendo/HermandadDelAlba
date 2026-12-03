import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { cronica, listarCanales, listarJugadores, misHilos, misTiradas, publicar, retirarPublicacion, tirarPeticion, type Canal, type Publicacion } from "../lib/api";
import { CAMPANA } from "../lib/campana";
import { defTipo, TIPOS_PUB, type TipoPub } from "../lib/cronica";
import { nubeConfigurada } from "../lib/supabase";
import { TarjetaPublicacion } from "../components/Publicacion";
import { ResumenHilo } from "../components/ResumenHilo";
import { Avisos } from "../components/Avisos";
import { escena } from "../lib/escenas";
import { usePedirFondo } from "../lib/fondo";
import { usePedirMusica } from "../lib/musica";
import { marcarCronicaVista } from "./Jugador";

/* La crónica: en cada canal, las publicaciones que abren un hilo (con su
   resumen). Cada hilo se abre aparte (HiloJugador), con todo en orden. */

const CLAVE_CANAL = "hermandad:canal";
const canalGuardado = () => {
  try { return Number(localStorage.getItem(CLAVE_CANAL)) || null; } catch { return null; }
};

/** Canales de la campaña y el elegido (recordado en este móvil). */
export function useCanales() {
  const canales = useQuery({ queryKey: ["canales"], queryFn: () => listarCanales(CAMPANA), enabled: nubeConfigurada });
  const [elegido, setElegido] = useState<number | null>(canalGuardado);
  const activos = (canales.data ?? []).filter((c) => c.activo);
  const canal = activos.find((c) => c.id === elegido) ?? activos[0];
  const elegir = (id: number) => {
    try { localStorage.setItem(CLAVE_CANAL, String(id)); } catch { /* sin almacenamiento */ }
    setElegido(id);
  };
  return { canales, activos, canal, elegir };
}

/** Cabecera del canal: pone su fondo detrás de toda la app y enseña el nombre y la descripción. */
export function CabeceraCanal({ canal }: { canal: Canal }) {
  usePedirFondo(escena(canal.escena)?.id);
  usePedirMusica(canal.musica);
  return (
    <div className="cabecera-canal">
      <span className="cabecera-canal-nombre"># {canal.nombre}</span>
      {canal.descripcion && <span className="cabecera-canal-texto">{canal.descripcion}</span>}
    </div>
  );
}

export function ChipsCanales({ activos, canal, elegir, contar }: { activos: Canal[]; canal?: Canal; elegir: (id: number) => void; contar?: (id: number) => number }) {
  if (activos.length < 2) return null;
  return (
    <nav className="chips canales" aria-label="Canales">
      {activos.map((c) => {
        const n = contar?.(c.id) ?? 0;
        return (
          <button key={c.id} type="button" aria-pressed={c.id === canal?.id} className={`chip ${c.id === canal?.id ? "activo" : ""}`} onClick={() => elegir(c.id)}>
            # {c.nombre}
            {n > 0 && <span className="globo">{n}</span>}
          </button>
        );
      })}
    </nav>
  );
}

export function Escribir({ jugadorId, canal }: { jugadorId: string; canal: Canal }) {
  const qc = useQueryClient();
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: nubeConfigurada });
  const otros = (jugadores.data ?? []).filter((j) => j.activo && j.id !== jugadorId);
  const [tipo, setTipo] = useState<TipoPub>("charla");
  const [texto, setTexto] = useState("");
  const [con, setCon] = useState("");
  const [privado, setPrivado] = useState(false);
  const def = defTipo(tipo)!;

  const enviar = useMutation({
    mutationFn: () =>
      publicar(jugadorId, {
        canal: canal.id,
        tipo,
        texto: texto.trim(),
        destinatario: def.conQuien ? con || null : null,
        privado,
      }),
    onSuccess: () => {
      setTexto("");
      qc.invalidateQueries({ queryKey: ["cronica", jugadorId, canal.id] });
    },
  });
  const falta = !texto.trim() || (def.conQuien && !con);

  return (
    <form
      className="pagina escribir"
      onSubmit={(e) => {
        e.preventDefault();
        if (!falta) enviar.mutate();
      }}
    >
      <div className="escribir-fila">
        <label>
          <span className="etiqueta">Qué es</span>
          <select className="campo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoPub)}>
            {TIPOS_PUB.filter((t) => !t.soloMaster).map((t) => (
              <option key={t.id} value={t.id}>{t.nombre}</option>
            ))}
          </select>
        </label>
        {def.conQuien && (
          <label>
            <span className="etiqueta">Con quién</span>
            <select className="campo" value={con} onChange={(e) => setCon(e.target.value)}>
              <option value="">Elige…</option>
              {otros.map((j) => <option key={j.id} value={j.id}>{j.nombre}</option>)}
            </select>
          </label>
        )}
      </div>
      <textarea className="campo" rows={3} maxLength={4000} placeholder={def.pista} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="escribir-opciones">
        {def.master === "siempre" && <span className="nota">El máster decide qué pasa: si hace falta tirar, te lo pedirá.</span>}
        <label className="casilla-linea">
          <input type="checkbox" checked={privado} onChange={(e) => setPrivado(e.target.checked)} />
          {def.conQuien ? " Conversación privada (solo vosotros y el máster)" : " Solo para el máster"}
        </label>
      </div>
      <button className="boton" disabled={falta || enviar.isPending}>{enviar.isPending ? "Enviando…" : `Publicar en #${canal.nombre}`}</button>
      {enviar.error && <p className="error">{enviar.error.message}</p>}
    </form>
  );
}

/** El botón de tirar lo que te ha pedido el máster. */
export function BotonTirar({ jugadorId, p, alTirar }: { jugadorId: string; p: Publicacion; alTirar: () => void }) {
  const tirar = useMutation({ mutationFn: () => tirarPeticion(jugadorId, p.id), onSuccess: alTirar });
  return (
    <div className="tirar-peticion">
      <button className="boton" disabled={tirar.isPending} onClick={() => tirar.mutate()}>
        🎲 {tirar.isPending ? "Tirando…" : p.modo === "d20" ? `Tirar ${p.habilidad ?? ""}` : `Tomar ${p.modo} en ${p.habilidad ?? ""}`}
      </button>
      {tirar.error && <p className="error">{tirar.error.message}</p>}
    </div>
  );
}

/** Lo que el máster te pide tirar, vea o no el hilo (quien escucha a escondidas
    tira sin ver la conversación). Las ya tiradas se quedan dos días, con su resultado. */
function TePidenTirar({ jugadorId }: { jugadorId: string }) {
  const qc = useQueryClient();
  const tiradas = useQuery({ queryKey: ["mis-tiradas", jugadorId], queryFn: () => misTiradas(jugadorId), enabled: nubeConfigurada, refetchInterval: 30_000, staleTime: 0 });
  const lista = tiradas.data ?? [];
  if (!lista.length) return null;
  const pendientes = lista.filter((t) => t.tirada === null);
  const hechas = lista.filter((t) => t.tirada !== null);
  const refrescar = () => ["mis-tiradas", "cronica", "hilo", "mis-hilos", "avisos"].forEach((k) => qc.invalidateQueries({ queryKey: [k, jugadorId] }));
  return (
    <>
      {pendientes.map((t) => (
        <TarjetaPublicacion
          key={t.id}
          p={t}
          enHilo
          pie={
            <>
              <BotonTirar jugadorId={jugadorId} p={t} alTirar={refrescar} />
              {t.ve_hilo && t.responde_a !== null && (
                <Link to="/j/$jugadorId/cronica/$hiloId" params={{ jugadorId, hiloId: String(t.responde_a) }} className="boton chico secundario abrir-hilo">Ver el hilo →</Link>
              )}
            </>
          }
        />
      ))}
      {hechas.length > 0 && (
        <details className="pagina plegable">
          <summary>
            <h2>Tus últimas tiradas</h2>
            <span className="tenue">{hechas.length}</span>
          </summary>
          <ul className="entradas">
            {hechas.map((t) => (
              <li key={t.id}>
                <span className="entrada-nombre">🎲 {t.habilidad}: {t.tirada}</span>
                {t.cd !== null && <span className="tenue-inline"> · CD {t.cd}</span>}
                {t.texto && t.texto !== "Tira." && <p className="entrada-texto">{t.texto}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** Los hilos abiertos en los que participas (de todos los canales): lo que te toca, a mano. */
function MisHilos({ jugadorId, canales }: { jugadorId: string; canales: Canal[] }) {
  const mios = useQuery({ queryKey: ["mis-hilos", jugadorId], queryFn: () => misHilos(jugadorId), enabled: nubeConfigurada, refetchInterval: 30_000, staleTime: 0 });
  const lista = mios.data ?? [];
  if (!lista.length) return null;
  const nombreCanal = (id: number) => canales.find((c) => c.id === id)?.nombre ?? "?";
  return (
    <section className="pagina">
      <h2>Tus hilos abiertos</h2>
      <div className="mis-hilos">
        {lista.map((h) => (
          <Link key={h.id} to="/j/$jugadorId/cronica/$hiloId" params={{ jugadorId, hiloId: String(h.id) }}>
            <span className="tenue-inline">#{nombreCanal(h.canal_id)}</span>
            <span>{h.texto}</span>
            {h.me_toca ? <span className="toca">🎲 Te toca</span> : <span className="toca">{h.estado === "espera" ? "Esperando tiradas" : "Espera al máster"}</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}

/** El canal: solo las publicaciones que abren un hilo, cada una con su resumen. */
function ListaHilos({ jugadorId, canal }: { jugadorId: string; canal: Canal }) {
  const qc = useQueryClient();
  const recientes = useQuery({
    queryKey: ["cronica", jugadorId, canal.id],
    queryFn: () => cronica(jugadorId, canal.id),
    enabled: nubeConfigurada,
    refetchInterval: 30_000,
    staleTime: 0, // al entrar, lo último: el máster puede haber pedido una tirada hace un momento
  });
  const [antiguas, setAntiguas] = useState<Publicacion[]>([]);
  const [sinMas, setSinMas] = useState(false);
  useEffect(() => { setAntiguas([]); setSinMas(false); }, [canal.id]);
  const todas = [...antiguas, ...(recientes.data ?? []).filter((p) => !antiguas.some((a) => a.id === p.id))];

  const anteriores = useMutation({
    mutationFn: () => cronica(jugadorId, canal.id, todas[0]?.id),
    onSuccess: (mas) => {
      if (mas.length < 60) setSinMas(true);
      setAntiguas((a) => [...mas, ...a]);
    },
  });
  const retirar = useMutation({
    mutationFn: (id: number) => retirarPublicacion(jugadorId, id),
    onSuccess: (_r, id) => {
      setAntiguas((a) => a.filter((p) => p.id !== id));
      qc.invalidateQueries({ queryKey: ["cronica", jugadorId, canal.id] });
    },
  });

  useEffect(() => {
    if (recientes.isSuccess) marcarCronicaVista(jugadorId);
  }, [recientes.isSuccess, recientes.dataUpdatedAt, jugadorId]);

  if (recientes.isLoading) return <p className="tenue-claro">Cargando…</p>;
  if (recientes.error) return <p className="error-claro">{recientes.error.message}</p>;

  return (
    <>
      {todas.length >= 60 && !sinMas && (
        <button className="boton chico claro centrado" disabled={anteriores.isPending} onClick={() => anteriores.mutate()}>
          {anteriores.isPending ? "Cargando…" : "Ver anteriores"}
        </button>
      )}
      {todas.length === 0 && <p className="tenue-claro">Nadie ha escrito aún en #{canal.nombre}.</p>}
      {todas.map((p) => (
        <TarjetaPublicacion
          key={p.id}
          p={p}
          pie={
            <>
              <ResumenHilo p={p} yo={jugadorId} a={{ to: "/j/$jugadorId/cronica/$hiloId", params: { jugadorId, hiloId: String(p.id) } }} />
              {p.jugador_id === jugadorId && (p.estado === "libre" || p.estado === "pendiente") && !p.respuestas && (
                <button
                  className="boton chico secundario pub-retirar"
                  disabled={retirar.isPending}
                  onClick={() => confirm("¿Retirar esta publicación? También se borra de Discord.") && retirar.mutate(p.id)}
                >
                  Retirar
                </button>
              )}
            </>
          }
        />
      ))}
      {retirar.error && <p className="error-claro">{retirar.error.message}</p>}
    </>
  );
}

export function Cronica() {
  const { jugadorId } = useParams({ from: "/j/$jugadorId" });
  const { canales, activos, canal, elegir } = useCanales();

  if (canales.isLoading) return <p className="tenue-claro">Cargando…</p>;
  if (canales.error) return <p className="error-claro">{canales.error.message}</p>;
  if (!canal) return <p className="tenue-claro">El máster todavía no ha abierto ningún canal.</p>;

  return (
    <>
      <Avisos jugadorId={jugadorId} />
      <TePidenTirar jugadorId={jugadorId} />
      <MisHilos jugadorId={jugadorId} canales={activos} />
      <ChipsCanales activos={activos} canal={canal} elegir={elegir} />
      <CabeceraCanal canal={canal} />
      <ListaHilos key={canal.id} jugadorId={jugadorId} canal={canal} />
      <Escribir jugadorId={jugadorId} canal={canal} />
    </>
  );
}
