// Fechas de noticias, sin zona fija: en el servidor salen en la zona del servidor (UTC) y en el navegador, en la hora local.

const dateFormat = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const dateTimeFormat = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

export function formatNewsDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

export function formatNewsDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}
