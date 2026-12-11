import Link from "next/link";
import { getHomeNews } from "@/api/news";
import RelativeTime from "@/components/ui/RelativeTime";
import { formatNewsDateTime } from "@/lib/newsDates";

/** Franja con la alerta vigente más reciente. Se oculta si no hay. */
export default async function HomeAlertBanner() {
  const { alert } = await getHomeNews();
  if (!alert?.publishedAt) return null;

  return (
    // Región con nombre, sin role="alert": no es una emergencia y se anunciaría en cada visita.
    <section aria-label="Alerta de la Red SARA">
      <Link
        href={`/noticias/${alert.slug}`}
        data-news-alert
        className="group block bg-error-container text-on-error-container border-b border-error px-5 lg:px-10 py-3 hover:brightness-95"
      >
        {/* Móvil: "Alerta" y fecha arriba, título abajo a todo el ancho. Escritorio: una fila. */}
        <div className="max-w-5xl mx-auto grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 lg:flex lg:gap-4">
          <span className="col-start-1 row-start-1 justify-self-start rounded-full border-2 border-current px-2.5 py-0.5 text-[0.8125em] font-bold uppercase tracking-wide">
            Alerta
          </span>
          <p className="col-span-2 row-start-2 min-w-0 text-[0.875em] sm:line-clamp-2 lg:flex-1 lg:text-[1em]">
            <strong className="font-bold">{alert.title}</strong>
            {alert.summary && (
              <span className="hidden sm:inline">
                <span aria-hidden="true"> — </span>
                {alert.summary}
              </span>
            )}
          </p>
          <p className="col-start-2 row-start-1 text-[0.8125em] lg:shrink-0 lg:text-[0.875em]">
            Publicada <RelativeTime dateTime={alert.publishedAt} fallback={formatNewsDateTime(alert.publishedAt)} />
          </p>
          <span className="col-start-3 row-span-2 row-start-1 inline-flex items-center gap-1 text-[0.875em] font-bold lg:shrink-0">
            {/* Solo el texto va subrayado; la flecha no, para que la línea no quede escalonada. */}
            <span className="underline underline-offset-2 group-hover:decoration-2">
              <span className="hidden sm:inline">Ver detalles</span>
              <span className="sm:hidden">Ver</span>
            </span>
            <span className="material-symbols-rounded text-lg no-underline" aria-hidden="true">arrow_forward</span>
          </span>
        </div>
      </Link>
    </section>
  );
}
