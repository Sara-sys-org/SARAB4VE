"use client";

import { useSyncExternalStore } from "react";
import { formatNewsDate, formatNewsDateTime } from "@/lib/newsDates";

// No se actualiza mientras la página está abierta.
const subscribe = () => () => {};

interface LocalTimeProps {
  /** Fecha ISO. */
  dateTime: string;
  /** Texto del servidor: se ve antes de hidratar. */
  fallback: string;
  withTime?: boolean;
}

/**
 * Fecha en la hora local del dispositivo, sin desajustes de hidratación.
 * @param props
 * @returns
 */
export default function LocalTime({ dateTime, fallback, withTime = false }: LocalTimeProps) {
  const label = useSyncExternalStore(
    subscribe,
    () => (withTime ? formatNewsDateTime(dateTime) : formatNewsDate(dateTime)),
    () => fallback,
  );
  return <time dateTime={dateTime}>{label}</time>;
}
