import type { AdminNews, AdminNewsStatus, AdminNewsSummary, NewsStatus } from "@/types";

export type NewsStatusFilter = AdminNewsStatus | "all";

export const NEWS_STATUS_FILTERS: { value: NewsStatusFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "draft", label: "Borradores" },
  { value: "published", label: "Publicadas" },
  { value: "scheduled", label: "Programadas" },
  { value: "expired", label: "Vencidas" },
];

// Con año: en el panel conviven noticias de años distintos.
const adminDateFormat = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * @param iso
 * @returns
 */
export function formatAdminNewsDate(iso: string): string {
  return adminDateFormat.format(new Date(iso));
}

export interface StatusAction {
  next: NewsStatus;
  label: string;
  busyLabel: string;
  icon: string;
}

/**
 * Botón de estado de una fila: los borradores se publican (o se programan si su fecha es futura); el resto se despublica.
 * @param news
 * @param now
 * @returns
 */
export function statusAction(news: AdminNewsSummary, now: number): StatusAction {
  if (news.status === "published") {
    return { next: "draft", label: "Despublicar", busyLabel: "Despublicando…", icon: "unpublished" };
  }
  const isFuture = news.publishedAt !== null && Date.parse(news.publishedAt) > now;
  return isFuture
    ? { next: "published", label: "Programar", busyLabel: "Programando…", icon: "schedule_send" }
    : { next: "published", label: "Publicar", busyLabel: "Publicando…", icon: "publish" };
}

/**
 * Aviso tras publicar o despublicar, según lo que devolvió la API.
 * @param news
 * @returns
 */
export function statusChangeMessage(news: AdminNews): string {
  switch (news.effectiveStatus) {
    case "published":
      return "Noticia publicada.";
    case "scheduled":
      return news.publishedAt
        ? `Noticia programada para el ${formatAdminNewsDate(news.publishedAt)}.`
        : "Noticia programada.";
    case "expired":
      return "La noticia se publicó, pero ya venció. Cambia la fecha de vencimiento al editarla.";
    case "draft":
      return "Noticia pasada a borrador.";
  }
}
