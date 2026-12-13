"use client";

import { useEffect, useRef, useState } from "react";
import { deleteNews, updateNews } from "@/api/news";
import Pagination from "@/components/layout/dashboard/Pagination";
import UserListControls from "@/components/layout/dashboard/UserListControls";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useAdminNewsList } from "@/hooks/useAdminNewsList";
import { NEWS_STATUS_FILTERS, statusAction, statusChangeMessage, type NewsStatusFilter } from "@/lib/newsAdmin";
import { alertService } from "@/services/alertService";
import { NEWS_LIMITS, type AdminNewsSummary } from "@/types";
import NewsAdminList from "./NewsAdminList";

const SECONDARY_BUTTON =
  "rounded-xl border border-outline-variant px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-container transition-colors";

/**
 * @param total
 * @returns
 */
function countLabel(total: number): string {
  return `${total} ${total === 1 ? "noticia" : "noticias"}`;
}

/**
 * @param error
 * @param fallback
 * @returns
 */
function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Listado de noticias del panel, con publicar, despublicar y eliminar.
 * @returns
 */
export default function NoticiasPage() {
  const list = useAdminNewsList();
  const { news, total, totalPages, page, hasLoaded, isLoading, error } = list;
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [toDelete, setToDelete] = useState<AdminNewsSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Solo se anuncian los resultados tras buscar o filtrar.
  const [announce, setAnnounce] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Noticia sobre la que se actuó: si su fila desaparece, el foco pasa al título.
  const focusIdRef = useRef<string | null>(null);

  useEffect(() => {
    const id = focusIdRef.current;
    if (!id) return;
    if (error !== null || !news.some((n) => n.id === id)) {
      focusIdRef.current = null;
      headingRef.current?.focus();
    } else if (!isLoading) {
      focusIdRef.current = null;
    }
  }, [news, isLoading, error]);

  /**
   * @param id
   * @param busy
   */
  function setBusy(id: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  /**
   * @param item
   */
  async function toggleStatus(item: AdminNewsSummary) {
    if (busyIds.has(item.id)) return;
    setBusy(item.id, true);
    try {
      const updated = await updateNews(item.id, { status: statusAction(item, list.fetchedAt).next });
      list.replaceItem(updated);
      const message = statusChangeMessage(updated);
      if (updated.effectiveStatus === "expired") alertService.warning(message);
      else alertService.success(message);
    } catch (err) {
      alertService.error(errorText(err, "No se pudo cambiar el estado."));
    } finally {
      focusIdRef.current = item.id;
      setBusy(item.id, false);
      list.refetch();
    }
  }

  async function confirmDelete() {
    const item = toDelete;
    if (!item || deleting) return;
    setDeleting(true);
    try {
      await deleteNews(item.id);
      focusIdRef.current = item.id;
      list.removeItem(item.id);
      alertService.success("Noticia eliminada.");
    } catch (err) {
      alertService.error(errorText(err, "No se pudo eliminar la noticia."));
    } finally {
      setDeleting(false);
      setToDelete(null);
      list.refetch();
    }
  }

  /**
   * @param value
   */
  function changeSearch(value: string) {
    setAnnounce(true);
    list.updateSearch(value);
  }

  /**
   * @param value
   */
  function changeStatus(value: NewsStatusFilter) {
    setAnnounce(true);
    list.updateStatusFilter(value);
  }

  function clearFilters() {
    setAnnounce(true);
    list.clearFilters();
  }

  return (
    <div>
      <div className="mb-6">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl sm:text-3xl font-bold text-on-surface">
          Noticias
        </h1>
        <p className="text-on-surface-variant mt-1 text-sm sm:text-base">
          {hasLoaded ? countLabel(total) : " "}
          {hasLoaded && isLoading && " · Actualizando…"}
        </p>
      </div>

      <UserListControls
        search={list.search}
        onSearchChange={changeSearch}
        statusFilter={list.statusFilter}
        onStatusChange={changeStatus}
        filters={NEWS_STATUS_FILTERS}
        searchLabel="Buscar por título"
        searchMaxLength={NEWS_LIMITS.search}
      />

      <p role="status" className="sr-only">
        {announce && hasLoaded ? `${countLabel(total)} ${total === 1 ? "encontrada" : "encontradas"}` : ""}
      </p>

      <div
        aria-busy={isLoading}
        className="rounded-2xl border border-outline-variant bg-surface-container-low overflow-hidden"
      >
        {error ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
            <p className="text-sm text-on-surface">{error}</p>
            <button type="button" onClick={list.refetch} className={SECONDARY_BUTTON}>
              Reintentar
            </button>
          </div>
        ) : !hasLoaded || (isLoading && news.length === 0) ? (
          <p className="text-center text-on-surface-variant py-10 text-sm">Cargando noticias…</p>
        ) : news.length === 0 ? (
          list.hasFilters ? (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="text-sm text-on-surface-variant">No hay noticias que coincidan con la búsqueda.</p>
              <button type="button" onClick={clearFilters} className={SECONDARY_BUTTON}>
                Limpiar filtros
              </button>
            </div>
          ) : (
            <p className="text-center text-on-surface-variant py-10 text-sm">Todavía no hay noticias.</p>
          )
        ) : (
          <NewsAdminList
            news={news}
            now={list.fetchedAt}
            busyIds={busyIds}
            caption={`Noticias, página ${page + 1} de ${Math.max(totalPages, 1)}`}
            onToggleStatus={toggleStatus}
            onDelete={setToDelete}
          />
        )}
      </div>

      <Pagination page={page} totalPages={totalPages} onPageChange={list.setPage} />

      <ConfirmDialog
        open={toDelete !== null}
        title="¿Eliminar noticia?"
        icon="delete"
        tone="danger"
        confirmLabel="Eliminar"
        loadingLabel="Eliminando…"
        isLoading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        Se eliminará «{toDelete?.title}» y sus imágenes. Esta acción no se puede deshacer.
      </ConfirmDialog>
    </div>
  );
}
