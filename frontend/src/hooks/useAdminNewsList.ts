import { useEffect, useState } from "react";
import { getAdminNews } from "@/api/news";
import type { NewsStatusFilter } from "@/lib/newsAdmin";
import type { AdminNewsSummary } from "@/types";

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 300;

interface Loaded {
  key: string;
  news: AdminNewsSummary[];
  total: number;
  /** Hora de la respuesta. */
  fetchedAt: number;
}

interface Failed {
  key: string;
  message: string;
}

/**
 * Listado del panel de noticias, con filtro, búsqueda, paginación y recarga.
 * @returns
 */
export function useAdminNewsList() {
  const [statusFilter, setStatusFilter] = useState<NewsStatusFilter>("all");
  const [search, setSearch] = useState("");
  // El texto buscado, tras la espera.
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);

  const key = JSON.stringify([statusFilter, query, page, reload]);

  useEffect(() => {
    const text = search.trim();
    if (text === query) return;
    const timer = setTimeout(() => {
      setQuery(text);
      setPage(0);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search, query]);

  useEffect(() => {
    let active = true;
    getAdminNews({
      status: statusFilter === "all" ? undefined : statusFilter,
      search: query || undefined,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    })
      .then((res) => {
        if (!active) return;
        // Página vacía, p. ej. tras eliminar su última noticia.
        const lastPage = Math.max(0, Math.ceil(res.total / PAGE_SIZE) - 1);
        if (res.news.length === 0 && page > lastPage) {
          setPage(lastPage);
          return;
        }
        setLoaded({ key, news: res.news, total: res.total, fetchedAt: Date.now() });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setFailed({ key, message: error instanceof Error ? error.message : "No se pudieron cargar las noticias." });
      });
    // Descarta la respuesta si la consulta cambió mientras tanto.
    return () => {
      active = false;
    };
  }, [key, statusFilter, query, page]);

  /**
   * @param value
   */
  function updateStatusFilter(value: NewsStatusFilter) {
    setStatusFilter(value);
    setPage(0);
  }

  function clearFilters() {
    setStatusFilter("all");
    setSearch("");
    setQuery("");
    setPage(0);
  }

  function refetch() {
    setReload((n) => n + 1);
  }

  /**
   * @param item
   */
  function replaceItem(item: AdminNewsSummary) {
    setLoaded((prev) => prev && { ...prev, news: prev.news.map((n) => (n.id === item.id ? item : n)) });
  }

  /**
   * @param id
   */
  function removeItem(id: string) {
    setLoaded(
      (prev) => prev && { ...prev, news: prev.news.filter((n) => n.id !== id), total: Math.max(0, prev.total - 1) },
    );
  }

  const total = loaded?.total ?? 0;

  return {
    news: loaded?.news ?? [],
    total,
    totalPages: Math.ceil(total / PAGE_SIZE),
    fetchedAt: loaded?.fetchedAt ?? 0,
    hasLoaded: loaded !== null,
    isLoading: loaded?.key !== key && failed?.key !== key,
    error: failed?.key === key ? failed.message : null,
    page,
    setPage,
    statusFilter,
    updateStatusFilter,
    search,
    updateSearch: setSearch,
    hasFilters: statusFilter !== "all" || query !== "",
    clearFilters,
    refetch,
    replaceItem,
    removeItem,
  };
}
