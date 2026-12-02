import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { cronica, fichaRevelada, listarCanales, listarJugadores, publicar, retirarPublicacion, type Canal, type Publicacion } from "../lib/api";
import { CAMPANA } from "../lib/campana";
import { defTipo, TIPOS_PUB, type TipoPub } from "../lib/cronica";
import { opcionesTirada } from "../lib/tiradas";
import { ElegirTirada, extraNum, sinTirada, type Eleccion } from "../components/ElegirTirada";
import { nubeConfigurada } from "../lib/supabase";
import { TarjetaPublicacion } from "../components/Publicacion";
import { CabeceraEscena } from "../components/Escena";
import { escena } from "../lib/escenas";
import { marcarCronicaVista } from "./Jugador";

/* La crónica: lo que pasa en cada canal, escrito por los jugadores (aquí o en
   Discord) y por el máster. Lo que pide máster queda "esperando" hasta que lo
   resuelva desde el despacho. */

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

/** Cabecera del canal: su ilustración (si tiene) con el nombre y la descripción encima. */
export function CabeceraCanal({ canal }: { canal: Canal }) {
  const e = escena(canal.escena);
  if (!e) return canal.descripcion ? <p className="tenue-claro">{canal.descripcion}</p> : null;
  return (
    <CabeceraEscena e={e}>
      <span className="escena-titulo"># {canal.nombre}</span>
      {canal.descripcion && <span className="escena-texto">{canal.descripcion}</span>}
    </CabeceraEscena>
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

function Escribir({ jugadorId, canal }: { jugadorId: string; canal: Canal }) {
  const qc = useQueryClient();
  const jugadores = useQuery({ queryKey: ["jugadores"], queryFn: listarJugadores, enabled: nubeConfigurada });
  // Misma consulta (y caché) que la cabecera: de aquí salen los bonificadores que se enseñan.
  const ficha = useQuery({ queryKey: ["ficha", jugadorId], queryFn: () => fichaRevelada(jugadorId), enabled: nubeConfigurada });
  const opciones = useMemo(() => opcionesTirada(ficha.data), [ficha.data]);
  const otros = (jugadores.data ?? []).filter((j) => j.activo && j.id !== jugadorId);
  const [tipo, setTipo] = useState<TipoPub>("charla");
  const [texto, setTexto] = useState("");
  const [con, setCon] = useState("");
  const [tirada, setTirada] = useState<Eleccion>(sinTirada);
  const [pide, setPide] = useState(false);
  const [privado, setPrivado] = useState(false);
  const def = defTipo(tipo)!;
  const solo = typeof def.tirada === "object" ? def.tirada.solo : undefined;
  // Al cambiar de tipo, la tirada elegida puede no valer (Artesanía solo deja Artesanía).
  const queValido = !!tirada.que && (!solo || tirada.que === `hab:${solo}` || tirada.que.startsWith(`hab:${solo}-`));
  const que = def.tirada && queValido ? tirada.que : null;

  const enviar = useMutation({
    mutationFn: () =>
      publicar(jugadorId, {
        canal: canal.id,
        tipo,
        texto: texto.trim(),
        destinatario: def.conQuien ? con || null : null,
        que,
        modo: tirada.modo,
        extra: extraNum(tirada),
        pideMaster: def.master === "siempre" || (def.master === "opcional" && pide),
        privado,
      }),
    onSuccess: () => {
      setTexto("");
      setTirada(sinTirada);
      qc.invalidateQueries({ queryKey: ["cronica", jugadorId, canal.id] });
    },
  });
  const falta = !texto.trim() || (def.conQuien && !con) || (def.tirada === "obligatoria" && !que);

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
      {def.tirada && (
        <ElegirTirada
          opciones={opciones}
          valor={queValido ? tirada : { ...tirada, que: "" }}
          cambiar={setTirada}
          obligatoria={def.tirada === "obligatoria"}
          solo={solo}
        />
      )}
      <textarea className="campo" rows={3} maxLength={4000} placeholder={def.pista} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="escribir-opciones">
        {def.master === "opcional" && (
          <label className="casilla-linea">
            <input type="checkbox" checked={pide} onChange={(e) => setPide(e.target.checked)} /> Que lo resuelva el máster
          </label>
        )}
        {def.master === "siempre" && <span className="nota">Lo resuelve el máster.</span>}
        <label className="casilla-linea">
          <input type="checkbox" checked={privado} onChange={(e) => setPrivado(e.target.checked)} /> Solo para el máster
        </label>
      </div>
      <button className="boton" disabled={falta || enviar.isPending}>
        {enviar.isPending ? "Enviando…" : que && tirada.modo === "d20" ? `Tirar y publicar en #${canal.nombre}` : `Publicar en #${canal.nombre}`}
      </button>
      {enviar.error && <p className="error">{enviar.error.message}</p>}
    </form>
  );
}

function Hilo({ jugadorId, canal }: { jugadorId: string; canal: Canal }) {
  const qc = useQueryClient();
  const recientes = useQuery({
    queryKey: ["cronica", jugadorId, canal.id],
    queryFn: () => cronica(jugadorId, canal.id),
    enabled: nubeConfigurada,
    refetchInterval: 30_000,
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
            p.jugador_id === jugadorId && (p.estado === "libre" || p.estado === "pendiente") && (
              <button
                className="boton chico secundario pub-retirar"
                disabled={retirar.isPending}
                onClick={() => confirm("¿Retirar esta publicación? También se borra de Discord.") && retirar.mutate(p.id)}
              >
                Retirar
              </button>
            )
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
      <ChipsCanales activos={activos} canal={canal} elegir={elegir} />
      <CabeceraCanal canal={canal} />
      <Hilo key={canal.id} jugadorId={jugadorId} canal={canal} />
      <Escribir jugadorId={jugadorId} canal={canal} />
    </>
  );
}
