// Lógica de la sección de noticias de la portada. Sin dependencias: también corre en el navegador.

export interface HomeNewsCategory {
  slug: string;
  name: string;
}

/** Noticia reducida que recibe el componente cliente. */
export interface HomeNewsItem {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category: HomeNewsCategory;
  authorName: string | null;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  isFeatured: boolean;
  /** Fecha ISO. */
  publishedAt: string;
  /** Fecha ya formateada en el servidor. */
  dateLabel: string;
}

export interface HomeView {
  main: HomeNewsItem | null;
  recent: HomeNewsItem[];
}

export const HOME_RECENT_COUNT = 3;

function byDateDesc(a: HomeNewsItem, b: HomeNewsItem): number {
  return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
}

/** Principal: la destacada si entra en el filtro; si no, la más reciente. */
export function pickHomeView(
  items: HomeNewsItem[],
  featuredId: string | null,
  categorySlug: string | null = null,
): HomeView {
  const pool = (categorySlug ? items.filter((n) => n.category.slug === categorySlug) : [...items]).sort(
    byDateDesc,
  );
  const main = pool.find((n) => n.id === featuredId) ?? pool[0] ?? null;
  const recent = pool.filter((n) => n !== main).slice(0, HOME_RECENT_COUNT);
  return { main, recent };
}

/** Categorías que tienen noticias, en el orden del catálogo. Las que no están en él van al final. */
export function homeCategories(
  items: HomeNewsItem[],
  catalog: { slug: string }[],
): HomeNewsCategory[] {
  const used = new Map<string, HomeNewsCategory>();
  for (const n of items) {
    if (!used.has(n.category.slug)) used.set(n.category.slug, n.category);
  }
  const order = new Map(catalog.map((c, i) => [c.slug, i]));
  const rank = (slug: string) => order.get(slug) ?? order.size;
  return [...used.values()].sort((a, b) => rank(a.slug) - rank(b.slug));
}
