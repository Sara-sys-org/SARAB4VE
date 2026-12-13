"use client";

import Link from "next/link";
import { useState } from "react";
import LocalTime from "@/components/ui/LocalTime";
import { pickHomeView, type HomeNewsCategory, type HomeNewsItem } from "@/lib/homeNews";

const ALERT_CATEGORY = "alertas";
// Que el foco no quede bajo el menú fijo ni bajo la barra inferior y el botón de voz.
const SCROLL_MARGIN = "scroll-mt-24 scroll-mb-48";

interface HomeNewsBrowserProps {
  items: HomeNewsItem[];
  featuredId: string | null;
  categories: HomeNewsCategory[];
}

/** Chips de categoría, destacada y recientes. Filtra sin pedir nada al servidor. */
export default function HomeNewsBrowser({ items, featuredId, categories }: HomeNewsBrowserProps) {
  const [category, setCategory] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const { main, recent } = pickHomeView(items, featuredId, category);

  function select(slug: string | null) {
    if (slug === category) return;
    setCategory(slug);
    const view = pickHomeView(items, featuredId, slug);
    const count = (view.main ? 1 : 0) + view.recent.length;
    const name = categories.find((c) => c.slug === slug)?.name;
    setAnnouncement(`Mostrando ${count} ${count === 1 ? "noticia" : "noticias"}${name ? ` de ${name}` : ""}`);
  }

  const chips: { slug: string | null; name: string }[] = [{ slug: null, name: "Todas" }, ...categories];

  return (
    <>
      {categories.length >= 2 && (
        <div className="mb-4">
          {/* Etiqueta visible: deja claro para qué sirven los botones. */}
          <p id="news-filter-label" className="mb-1 text-[0.875em] font-semibold text-on-surface-variant">
            Filtrar por categoría
          </p>
          {/* Móvil: fila corrediza (la siguiente opción asoma). Escritorio: se acomodan en varias filas. */}
          <div
            role="group"
            aria-labelledby="news-filter-label"
            className="-mx-5 px-5 py-2 flex gap-2 overflow-x-auto lg:mx-0 lg:px-0 lg:flex-wrap lg:overflow-visible"
          >
            {chips.map((chip) => {
              const active = chip.slug === category;
              return (
                <button
                  key={chip.slug ?? "todas"}
                  type="button"
                  data-news-chip
                  aria-pressed={active}
                  onClick={() => select(chip.slug)}
                  className={`shrink-0 px-4 rounded-full border-2 text-[0.875em] font-semibold cursor-pointer transition-colors scroll-mx-5 ${SCROLL_MARGIN} ${
                    active
                      ? "bg-primary text-on-primary border-primary"
                      : "bg-surface-container-lowest text-on-surface border-outline-variant hover:border-on-surface"
                  }`}
                >
                  {chip.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Anuncia el resultado del filtro al lector de pantalla. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>

      {main && (
        <div className={recent.length > 0 ? "grid gap-6 lg:grid-cols-[3fr_2fr]" : "grid"}>
          <FeaturedCard news={main} wide={recent.length === 0} />
          {recent.length > 0 && (
            // Móvil: carrusel horizontal. Escritorio: lista vertical.
            <ul
              role="list"
              aria-label="Más noticias"
              className="-mx-5 px-5 pt-1 pb-3 flex gap-4 overflow-x-auto snap-x snap-proximity scroll-px-5 motion-safe:scroll-smooth lg:mx-0 lg:p-0 lg:flex-col lg:overflow-visible"
            >
              {recent.map((news) => (
                <li
                  key={news.id}
                  className="snap-start shrink-0 w-[80%] sm:w-[45%] lg:w-auto"
                  // Con Tab, muestra la tarjeta entera y no solo el borde.
                  onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })}
                >
                  <NewsCard news={news} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

function CategoryPill({ category }: { category: HomeNewsCategory }) {
  // text-error no pasa contraste en alto contraste; se usan píldoras tonales.
  const tone =
    category.slug === ALERT_CATEGORY
      ? "bg-error-container text-on-error-container"
      : "bg-primary-fixed text-primary";
  return <span className={`rounded-full px-2.5 py-0.5 text-[0.8125em] font-bold ${tone}`}>{category.name}</span>;
}

function Cover({ src, alt, className }: { src: string | null; alt: string; className: string }) {
  if (!src) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-surface-container-high text-on-surface-variant`}
        aria-hidden="true"
      >
        <span className="material-symbols-rounded text-3xl">newspaper</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" decoding="async" className={`${className} object-cover`} />
  );
}

const CARD =
  "relative overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-primary";

// El enlace del título se estira sobre toda la tarjeta.
const STRETCHED_LINK = `after:absolute after:inset-0 hover:underline underline-offset-2 ${SCROLL_MARGIN}`;

function FeaturedCard({ news, wide }: { news: HomeNewsItem; wide: boolean }) {
  return (
    <article className={`${CARD} flex flex-col ${wide ? "lg:flex-row" : ""}`}>
      {/* Sin imagen, queda como tarjeta de texto. */}
      {news.coverImageUrl && (
        <Cover
          src={news.coverImageUrl}
          alt={news.coverImageAlt ?? ""}
          className={`w-full aspect-video ${wide ? "lg:w-1/2" : ""}`}
        />
      )}
      <div className="flex flex-1 flex-col gap-3 p-5 lg:p-6">
        <div className="flex flex-wrap items-center gap-2">
          {news.isFeatured && (
            <span className="rounded-full border-2 border-current px-2.5 py-0.5 text-[0.8125em] font-bold uppercase tracking-wide text-primary">
              Destacada
            </span>
          )}
          <CategoryPill category={news.category} />
        </div>
        <p className="text-[0.875em] text-on-surface-variant">
          <LocalTime dateTime={news.publishedAt} fallback={news.dateLabel} />
          {news.authorName && (
            <>
              <span aria-hidden="true"> · </span>
              {news.authorName}
            </>
          )}
        </p>
        <h3 className="text-xl lg:text-2xl font-bold leading-snug text-on-surface">
          <Link href={`/noticias/${news.slug}`} className={STRETCHED_LINK}>
            {news.title}
          </Link>
        </h3>
        {news.summary && <p className="text-on-surface-variant line-clamp-3">{news.summary}</p>}
        {/* Solo visual: el enlace es el título. */}
        <span className="mt-auto inline-flex items-center gap-1 font-bold text-primary" aria-hidden="true">
          Leer noticia
          <span className="material-symbols-rounded text-lg">arrow_forward</span>
        </span>
      </div>
    </article>
  );
}

function NewsCard({ news }: { news: HomeNewsItem }) {
  return (
    <article className={`${CARD} h-full flex flex-col gap-3 p-3 lg:flex-row lg:gap-4`}>
      <Cover
        src={news.coverImageUrl}
        alt=""
        className="w-full aspect-video rounded-xl shrink-0 lg:w-28 lg:h-28 lg:aspect-auto"
      />
      <div className="min-w-0 flex flex-col items-start gap-1.5">
        <CategoryPill category={news.category} />
        <h3 className="text-base font-bold leading-snug text-on-surface">
          <Link href={`/noticias/${news.slug}`} className={STRETCHED_LINK}>
            {news.title}
          </Link>
        </h3>
        <p className="text-[0.875em] text-on-surface-variant">
          <LocalTime dateTime={news.publishedAt} fallback={news.dateLabel} />
        </p>
      </div>
    </article>
  );
}
