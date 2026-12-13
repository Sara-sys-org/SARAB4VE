import StatusBadge from "@/components/layout/dashboard/StatusBadge";
import { formatAdminNewsDate, statusAction } from "@/lib/newsAdmin";
import type { AdminNewsSummary } from "@/types";

const PILL = "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold";
const TH = "px-4 py-3 font-semibold whitespace-nowrap";
const TD = "px-4 py-3 align-top";

interface NewsAdminListProps {
  news: AdminNewsSummary[];
  /** Hora de la respuesta del listado. */
  now: number;
  /** Noticias con un cambio de estado en curso. */
  busyIds: ReadonlySet<string>;
  caption: string;
  onToggleStatus: (news: AdminNewsSummary) => void;
  onDelete: (news: AdminNewsSummary) => void;
}

/**
 * Tabla en escritorio y tarjetas en pantallas angostas.
 * @param props
 * @returns
 */
export default function NewsAdminList({ news, now, busyIds, caption, onToggleStatus, onDelete }: NewsAdminListProps) {
  const actions = (item: AdminNewsSummary) => (
    <Actions
      news={item}
      now={now}
      busy={busyIds.has(item.id)}
      onToggleStatus={onToggleStatus}
      onDelete={onDelete}
    />
  );

  return (
    <>
      {/* Con letra grande la tabla puede desbordar: la caja se desplaza y se puede recorrer con el teclado. */}
      <div role="region" aria-label="Tabla de noticias" tabIndex={0} className="relative hidden xl:block overflow-x-auto">
        <table className="w-full text-left text-[0.875em]">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-outline-variant text-on-surface-variant">
            <tr>
              <th scope="col" className={TH}>Título</th>
              <th scope="col" className={TH}>Categoría</th>
              <th scope="col" className={TH}>Estado</th>
              <th scope="col" className={TH}>Destacada / Alerta</th>
              <th scope="col" className={TH}>Publicación</th>
              <th scope="col" className={TH}>Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {news.map((item) => (
              <tr key={item.id}>
                <th scope="row" className={`${TD} min-w-[14em] font-semibold text-on-surface break-words`}>
                  {item.title}
                </th>
                <td className={TD}>{item.category.name}</td>
                <td className={TD}>
                  <StatusBadge status={item.effectiveStatus} />
                </td>
                <td className={TD}>
                  <Highlights news={item} />
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  <Dates news={item} />
                </td>
                <td className={TD}>{actions(item)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="xl:hidden divide-y divide-outline-variant">
        {news.map((item) => (
          <li key={item.id} className="flex flex-col gap-3 p-4 sm:p-5">
            <div className="min-w-0">
              <h2 className="font-semibold text-on-surface break-words">{item.title}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={item.effectiveStatus} />
                <span className={`${PILL} bg-primary-fixed text-primary`}>
                  <span className="sr-only">Categoría: </span>
                  {item.category.name}
                </span>
                {item.isFeatured && <FeaturedPill />}
                {item.isAlert && <AlertPill />}
              </div>
              <p className="mt-2 text-[0.875em] text-on-surface-variant">
                Publicación: <Dates news={item} />
              </p>
            </div>
            <div className="text-[0.875em]">{actions(item)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}

function FeaturedPill() {
  return <span className={`${PILL} border-2 border-current text-primary`}>Destacada</span>;
}

function AlertPill() {
  return <span className={`${PILL} bg-error-container text-on-error-container`}>Alerta</span>;
}

/**
 * @param props
 * @returns
 */
function Highlights({ news }: { news: AdminNewsSummary }) {
  if (!news.isFeatured && !news.isAlert) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Ninguna</span>
      </>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {news.isFeatured && <FeaturedPill />}
      {news.isAlert && <AlertPill />}
    </div>
  );
}

/**
 * @param props
 * @returns
 */
function Dates({ news }: { news: AdminNewsSummary }) {
  return (
    <>
      {news.publishedAt ? (
        <time dateTime={news.publishedAt}>{formatAdminNewsDate(news.publishedAt)}</time>
      ) : (
        "Sin fecha"
      )}
      {news.expiresAt && (
        <span className="block mt-0.5 text-on-surface-variant">
          Vence el <time dateTime={news.expiresAt}>{formatAdminNewsDate(news.expiresAt)}</time>
        </span>
      )}
    </>
  );
}

interface ActionsProps {
  news: AdminNewsSummary;
  now: number;
  busy: boolean;
  onToggleStatus: (news: AdminNewsSummary) => void;
  onDelete: (news: AdminNewsSummary) => void;
}

/**
 * @param props
 * @returns
 */
function Actions({ news, now, busy, onToggleStatus, onDelete }: ActionsProps) {
  const action = statusAction(news, now);
  return (
    <div className="flex flex-wrap gap-2">
      <ActionButton
        icon={action.icon}
        label={busy ? action.busyLabel : action.label}
        title={news.title}
        busy={busy}
        onClick={() => onToggleStatus(news)}
      />
      <ActionButton icon="delete" label="Eliminar" title={news.title} busy={busy} danger onClick={() => onDelete(news)} />
    </div>
  );
}

interface ActionButtonProps {
  icon: string;
  label: string;
  /** Título de la noticia, solo para el lector de pantalla. */
  title: string;
  busy: boolean;
  danger?: boolean;
  onClick: () => void;
}

/**
 * Texto directo en el botón y sin aria-label: así se lee en alto contraste.
 * aria-disabled en vez de disabled, para no perder el foco.
 * @param props
 * @returns
 */
function ActionButton({ icon, label, title, busy, danger = false, onClick }: ActionButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
      className={`inline-flex items-center gap-1.5 rounded-xl border border-outline-variant px-3 py-2 font-semibold whitespace-nowrap transition-colors hover:bg-surface-container aria-disabled:cursor-wait aria-disabled:opacity-60 ${
        danger ? "text-error" : "text-on-surface"
      }`}
    >
      <span className="material-symbols-rounded text-[1.25em]" aria-hidden="true">
        {icon}
      </span>
      {label}
      <span className="sr-only">: {title}</span>
    </button>
  );
}
