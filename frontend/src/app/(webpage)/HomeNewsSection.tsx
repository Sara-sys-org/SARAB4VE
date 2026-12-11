import Link from "next/link";
import { getHomeNews, getNewsCategories } from "@/api/news";
import { homeCategories, type HomeNewsItem } from "@/lib/homeNews";
import { formatNewsDate } from "@/lib/newsDates";
import type { NewsSummary } from "@/types";
import HomeNewsBrowser from "./HomeNewsBrowser";

/** Solo lo que necesita el navegador; la fecha va ya formateada. */
function toItem(news: NewsSummary, publishedAt: string): HomeNewsItem {
  return {
    id: news.id,
    slug: news.slug,
    title: news.title,
    summary: news.summary,
    category: { slug: news.category.slug, name: news.category.name },
    authorName: news.authorName,
    coverImageUrl: news.coverImageUrl,
    coverImageAlt: news.coverImageAlt,
    isFeatured: news.isFeatured,
    publishedAt,
    dateLabel: formatNewsDate(publishedAt),
  };
}

/** Sección de noticias de la portada. Se oculta si no hay ninguna. */
export default async function HomeNewsSection() {
  const [{ featured, latest }, catalog] = await Promise.all([getHomeNews(), getNewsCategories()]);

  // Une destacada y recientes sin repetir.
  const unique = new Map<string, NewsSummary>();
  for (const news of featured ? [featured, ...latest] : latest) unique.set(news.id, news);
  const items = [...unique.values()].flatMap((n) => (n.publishedAt ? [toItem(n, n.publishedAt)] : []));
  if (items.length === 0) return null;

  return (
    <section className="px-5 lg:px-10 py-12 border-b border-outline-variant" aria-labelledby="news-heading">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 mb-6">
          <div>
            <h2 id="news-heading" className="text-2xl font-bold text-on-surface mb-2">
              Noticias de la Red SARA
            </h2>
            <p className="text-on-surface-variant">Alertas, jornadas y novedades de la red de apoyo.</p>
          </div>
          <Link
            href="/noticias"
            className="inline-flex items-center gap-1 font-bold text-primary hover:underline underline-offset-4"
          >
            Ver todas<span className="sr-only"> las noticias</span>
            <span className="material-symbols-rounded text-lg" aria-hidden="true">arrow_forward</span>
          </Link>
        </div>
        <HomeNewsBrowser
          items={items}
          featuredId={featured?.id ?? null}
          categories={homeCategories(items, catalog)}
        />
      </div>
    </section>
  );
}
