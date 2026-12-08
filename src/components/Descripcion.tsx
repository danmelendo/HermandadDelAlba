/* La descripción de un rasgo, dote o conjuro, legible: un párrafo por línea y
   las etiquetas de las reglas («Beneficio:», «Normal:», «Especial:»…) en negrita. */
const ETIQUETA = /^([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü/() ]{1,30}):\s+/;
export function Descripcion({ texto }: { texto: string }) {
  const parrafos = texto.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return (
    <div className="entrada-texto">
      {parrafos.map((l, i) => {
        const m = ETIQUETA.exec(l);
        return (
          <p key={i}>
            {m ? <><b>{m[1]}:</b> {l.slice(m[0].length)}</> : l}
          </p>
        );
      })}
    </div>
  );
}
