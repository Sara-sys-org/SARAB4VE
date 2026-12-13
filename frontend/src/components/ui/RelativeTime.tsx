"use client";

import { useSyncExternalStore } from "react";
import { formatNewsDateTime } from "@/lib/newsDates";

const MAX_AGE_SECONDS = 7 * 24 * 3600;
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

// No se actualiza mientras la página está abierta.
const subscribe = () => () => {};

let formatter: Intl.RelativeTimeFormat | undefined;

/** "hace 2 horas", "ayer"… o null si es muy antigua o futura. */
function relativeLabel(iso: string): string | null {
  const seconds = (Date.parse(iso) - Date.now()) / 1000;
  if (Number.isNaN(seconds) || seconds > 60 || seconds < -MAX_AGE_SECONDS) return null;
  // "always" da "hace 2 días" (más claro que "anteayer"); "ayer" se pone a mano.
  formatter ??= new Intl.RelativeTimeFormat("es", { numeric: "always" });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      const value = Math.trunc(seconds / size);
      return unit === "day" && value === -1 ? "ayer" : formatter.format(value, unit);
    }
  }
  return "ahora";
}

interface RelativeTimeProps {
  /** Fecha ISO. */
  dateTime: string;
  /** Texto del servidor: se ve antes de hidratar. */
  fallback: string;
}

/** Fecha relativa calculada en el navegador, sin desajustes de hidratación. */
export default function RelativeTime({ dateTime, fallback }: RelativeTimeProps) {
  const label = useSyncExternalStore(
    subscribe,
    // Muy antigua: fecha y hora locales.
    () => relativeLabel(dateTime) ?? formatNewsDateTime(dateTime),
    () => fallback,
  );
  return <time dateTime={dateTime}>{label}</time>;
}
