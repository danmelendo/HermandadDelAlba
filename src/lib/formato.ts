import type { ObjetoDado } from "./api";

export function oro(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return `${v.toLocaleString("es-ES", { maximumFractionDigits: 2 })} po`;
}

export function oroConSigno(n: number | string): string {
  const v = Number(n);
  return `${v > 0 ? "+" : "−"}${oro(Math.abs(v))}`;
}

export const objetosTexto = (objs: ObjetoDado[]) =>
  objs.map((o) => (o.cantidad > 1 ? `${o.item} ×${o.cantidad}` : o.item)).join(", ");

const rtf = new Intl.RelativeTimeFormat("es", { numeric: "auto" });

/** "hace 5 minutos", "ayer", "hace 3 días"… */
export function haceCuanto(iso: string): string {
  const seg = (new Date(iso).getTime() - Date.now()) / 1000;
  const tramos: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60],
  ];
  for (const [u, s] of tramos) if (Math.abs(seg) >= s) return rtf.format(Math.round(seg / s), u);
  return "ahora mismo";
}
