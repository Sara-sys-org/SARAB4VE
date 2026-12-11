// Fechas de noticias. Usar solo en el servidor, para que el texto no cambie al hidratar.

export const NEWS_TIME_ZONE = "America/Caracas";

const dateFormat = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: NEWS_TIME_ZONE,
});

const dateTimeFormat = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: NEWS_TIME_ZONE,
});

export function formatNewsDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

export function formatNewsDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}
