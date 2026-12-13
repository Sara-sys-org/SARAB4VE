import type { STATUS_USERS } from "@/types/index";

interface StatusFilter<T extends string> {
  value: T | "all";
  label: string;
}

const STATUS_FILTERS: StatusFilter<STATUS_USERS>[] = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "Pendientes" },
  { value: "approved", label: "Aprobados" },
  { value: "rejected", label: "Rechazados" },
  { value: "suspended", label: "Suspendidos" },
];

interface UserListControlsProps<T extends string> {
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: T | "all";
  onStatusChange: (value: T | "all") => void;
  /** Por defecto, los estados de usuario. */
  filters?: readonly StatusFilter<T>[];
  searchLabel?: string;
  searchMaxLength?: number;
}

export default function UserListControls<T extends string = STATUS_USERS>({
  search,
  onSearchChange,
  statusFilter,
  onStatusChange,
  filters = STATUS_FILTERS as unknown as StatusFilter<T>[],
  searchLabel = "Buscar por nombre o email",
  searchMaxLength,
}: UserListControlsProps<T>) {
  return (
    <div className="space-y-3 mb-5">
      <div className="relative">
        <span data-list-search className="material-symbols-rounded absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-xl" aria-hidden="true">
          search
        </span>
        <input
          type="search"
          data-list-search
          aria-label={searchLabel}
          placeholder={`${searchLabel}...`}
          maxLength={searchMaxLength}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full rounded-xl border border-outline-variant bg-background pl-11 pr-4 py-2.5 text-sm"
        />
      </div>

      <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            data-filter-chip
            aria-pressed={statusFilter === f.value}
            onClick={() => onStatusChange(f.value)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
              statusFilter === f.value
                ? "bg-primary text-on-primary"
                : "border border-outline-variant text-on-surface-variant hover:bg-primary/10 hover:text-primary"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
