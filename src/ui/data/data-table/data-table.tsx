"use client";
/*
 * DataTable on TanStack Table (headless): a page the server sorted and cut
 * (`page`), or every row, sorted and paged here (`rows`); multi-sort, column visibility, row selection with bulk actions, density,
 * loading/empty/error states and a card list below md.
 * Styling adapted from TailAdmin free v2.5.2 (MIT) table.tsx.
 */
import {
  columnVisibilityFeature,
  flexRender,
  rowSelectionFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type RowSelectionState,
} from "@tanstack/react-table";
import { Columns3, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { Page } from "@/platform/pagination";
import { useDensity, usePermissions } from "../../layout/shell-context";
import { cn } from "../../lib/cn";
import { Button } from "../../primitives/button";
import { Checkbox } from "../../primitives/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../../primitives/dropdown-menu";
import { Skeleton } from "../../primitives/skeleton";
import { Pagination } from "../pagination";
import { SortButton, type SortDirection } from "../sort-header";
import { EmptyState, ErrorState } from "../states";
import { pageRows, sortRows, type SortValue } from "./state/in-memory-query";
import { toggleSort, withCursor, type TableState } from "./state/table-state";
import { SavedViewsMenu } from "./saved-views-menu";
import { useTablePrefs } from "./use-table-prefs";

/** Elements that keep their own click inside a linked row. */
const ROW_CONTROLS =
  "a,button,input,select,textarea,summary,label,[role=button],[role=checkbox],[role=switch],[role=combobox],[role=link],[role=menuitem],[tabindex='0']";

interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: "start" | "end";
  /** Can the user hide it (default true)? */
  hideable?: boolean;
  defaultHidden?: boolean;
  /** Role in card mode (< md). Default "meta". */
  card?: "title" | "subtitle" | "meta" | "badge" | "hidden";
  /** Keep the cell on one line (identifiers, dates, periods). End-aligned cells never wrap. */
  nowrap?: boolean;
  className?: string;
}

/** A column of a table whose server sorts: `sortable` when the server can sort by it. */
export interface DataTableColumn<T> extends Column<T> {
  sortable?: boolean;
}

/**
 * A column of a table that has every row. Every column sorts (Max
 * 2026-12-29): `sortValue` is what it sorts by, the way the cell reads.
 * `sortable: false` is for a column of buttons only.
 */
export type SortableColumn<T> = Column<T> &
  ({ sortValue: (row: T) => SortValue; sortable?: true } | { sortValue?: never; sortable: false });

export interface BulkAction {
  id: string;
  label: string;
  icon?: ReactNode;
  permission?: string;
  tone?: "default" | "danger";
  onRun: (ids: string[]) => void;
}

interface TableProps<T> {
  tableId: string;
  /** Accessible name of the table. */
  label: string;
  getRowId: (row: T) => string;
  state: TableState;
  onStateChange: (state: TableState) => void;
  status: "loading" | "error" | "ready";
  error?: { code?: string; requestId?: string };
  onRetry?: () => void;
  bulkActions?: readonly BulkAction[];
  /** Makes the whole row (and phone card) a link: the title cell holds the real link, stretched over the row; buttons and links inside the row stay clickable. */
  rowHref?: (row: T) => string;
  linkAs?: React.ElementType;
  empty?: { title: ReactNode; description?: ReactNode; action?: ReactNode };
  summary?: ReactNode;
  toolbar?: ReactNode;
  /**
   * Marks a row with a bar at its start edge in a status colour (the register's
   * orange "no contract file" marker, ADR-101). The colour is never the only
   * signal: the row also shows a badge or text saying why.
   */
  rowTone?: (row: T) => RowTone | undefined;
}

export type DataTableProps<T> = TableProps<T> &
  (
    | {
        /** One page, already sorted and cut by the server. */
        page: Page<T> | undefined;
        /** The server sorts by one column only: Shift+click replaces it. */
        singleSort?: boolean;
        columns: readonly DataTableColumn<T>[];
        rows?: never;
      }
    | {
        /** Every row after search and filters: the table sorts and pages them. */
        rows: readonly T[];
        columns: readonly SortableColumn<T>[];
        page?: never;
        singleSort?: never;
      }
  );

/** Start-edge bar colours a row can carry. */
export type RowTone = "warning";

const ROW_TONE_BAR: Record<RowTone, string> = {
  warning: "border-s-4 border-s-warning",
};

type ColumnMeta = { col: Column<unknown>; sortable: boolean };

const features = tableFeatures({ columnVisibilityFeature, rowSelectionFeature });
type Features = typeof features;

export function DataTable<T extends RowData>({
  singleSort = false,
  tableId,
  label,
  columns,
  page: serverPage,
  rows,
  getRowId,
  state,
  onStateChange,
  status,
  error,
  onRetry,
  bulkActions = [],
  rowHref,
  linkAs: LinkAs = "a",
  empty,
  summary,
  toolbar,
  rowTone,
}: DataTableProps<T>) {
  const t = useTranslations("ui.table");
  const density = useDensity();
  const permissions = usePermissions();
  const actions = bulkActions.filter((a) => !a.permission || permissions.has(a.permission));
  const selectable = actions.length > 0;
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  // A bulk action must only ever touch rows the user can see: drop the selection
  // whenever the page, search, sort or filters change (adjust state during render).
  const viewKey = JSON.stringify([state.cursor, state.q, state.sort, state.filters]);
  const [selectionView, setSelectionView] = useState(viewKey);
  if (selectionView !== viewKey) {
    setSelectionView(viewKey);
    setRowSelection({});
  }
  const defaultPrefs = useMemo(
    () => ({
      v: 1 as const,
      hiddenColumns: columns.filter((c) => c.defaultHidden).map((c) => c.id),
    }),
    [columns],
  );
  const [prefs, setPrefs] = useTablePrefs(tableId, defaultPrefs);

  const page = useMemo(() => {
    if (!rows) return serverPage && { ...serverPage, first: state.cursor === null };
    const all: readonly { id: string }[] = columns;
    const valueOf = (id: string) =>
      (all.find((c) => c.id === id) as SortableColumn<T> | undefined)?.sortValue;
    return pageRows(sortRows(rows, state.sort, valueOf), state);
  }, [rows, serverPage, columns, state]);

  const columnVisibility: Record<string, boolean> = useMemo(
    () => Object.fromEntries(prefs.hiddenColumns.map((id) => [id, false])),
    [prefs.hiddenColumns],
  );

  const defs = useMemo<ColumnDef<Features, T>[]>(() => {
    const base: ColumnDef<Features, T>[] = columns.map((col) => ({
      id: col.id,
      header: col.header,
      cell: ({ row }) => col.cell(row.original),
      enableHiding: col.hideable !== false,
      meta: {
        col: col as Column<unknown>,
        // Every row is here: a column sorts unless it says it can't.
        sortable: rows ? col.sortable !== false : col.sortable === true,
      } satisfies ColumnMeta,
    }));
    if (!selectable) return base;
    return [
      {
        id: "__select",
        enableHiding: false,
        header: ({ table }) => (
          <Checkbox
            aria-label={t("selectAll")}
            checked={table.getIsAllRowsSelected()}
            indeterminate={table.getIsSomeRowsSelected()}
            onCheckedChange={(v) => table.toggleAllRowsSelected(!!v)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={t("selectRow")}
            checked={row.getIsSelected()}
            onCheckedChange={(v) => row.toggleSelected(!!v)}
          />
        ),
      },
      ...base,
    ];
  }, [columns, rows, selectable, t]);

  const items = useMemo(() => page?.items ?? [], [page]);
  const table = useTable({
    features,
    data: items,
    columns: defs,
    getRowId: (row: T) => getRowId(row),
    enableRowSelection: selectable,
    state: { rowSelection, columnVisibility },
    onRowSelectionChange: setRowSelection,
  });

  const selectedIds = Object.keys(rowSelection).filter((id) => rowSelection[id]);
  const rowH = density === "compact" ? "h-row-compact" : "h-row-comfortable";
  const visibleCols = table.getVisibleLeafColumns();
  const titleCol = columns.find((c) => c.card === "title") ?? columns[0];

  const hideableCols = columns.filter((c) => c.hideable !== false);
  const toggleHidden = (id: string, visible: boolean) => {
    const hidden = new Set(prefs.hiddenColumns);
    if (visible) hidden.delete(id);
    else hidden.add(id);
    setPrefs({ ...prefs, hiddenColumns: [...hidden] });
  };

  const ariaSort = (id: string): SortDirection => {
    const s = state.sort.find((x) => x.id === id);
    return !s ? "none" : s.desc ? "descending" : "ascending";
  };

  /** The place among several sorted columns; one alone needs no number. */
  const sortRank = (id: string): number | undefined => {
    const place = state.sort.findIndex((x) => x.id === id) + 1;
    return state.sort.length > 1 && place > 0 ? place : undefined;
  };

  const onRowClick = (e: MouseEvent<HTMLTableRowElement>) => {
    if (e.defaultPrevented || e.button !== 0) return;
    const target = e.target as Element;
    // React bubbles events from portals (menus, dialogs); ignore those, and
    // any control inside the row, including the row's own link.
    if (!e.currentTarget.contains(target)) return;
    const control = target.closest(ROW_CONTROLS);
    if (control && e.currentTarget.contains(control)) return;
    if (window.getSelection()?.toString()) return;
    const link = e.currentTarget.querySelector<HTMLAnchorElement>("a[data-row-link]");
    if (!link) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey) window.open(link.href, "_blank", "noopener");
    else link.click();
  };

  // stretch: the card list (li) stretches the link over the card with ::after.
  // Table rows don't: Safari ignores position: relative on <tr> (WebKit bug
  // 240961), so the overlay would cover the whole page. Rows navigate through
  // onRowClick instead.
  const renderTitle = (row: T, stretch: boolean) => {
    const content = titleCol ? titleCol.cell(row) : null;
    if (!rowHref) return content;
    return (
      <LinkAs
        href={rowHref(row)}
        data-row-link=""
        className={cn(
          "font-medium text-text group-hover/row:text-primary hover:underline",
          stretch && "after:absolute after:inset-0 after:content-['']",
        )}
      >
        {content}
      </LinkAs>
    );
  };

  const body = (() => {
    if (status === "loading") {
      return (
        <div aria-busy="true" aria-live="polite" className="flex flex-col gap-3 p-card">
          <span className="sr-only">{t("loading")}</span>
          <Skeleton rows={8} />
        </div>
      );
    }
    if (status === "error") {
      return <ErrorState code={error?.code} requestId={error?.requestId} onRetry={onRetry} />;
    }
    if (items.length === 0) {
      return (
        <EmptyState
          title={empty?.title ?? t("emptyTitle")}
          description={empty?.description ?? t("emptyDescription")}
          action={empty?.action}
        />
      );
    }
    return null;
  })();

  return (
    <div
      data-slot="data-table"
      // Named for on-screen guides (ADR-105).
      data-guide={`table.${tableId}`}
      className="flex min-w-0 flex-col rounded-lg border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">{toolbar}</div>
        <SavedViewsMenu
          tableId={tableId}
          state={state}
          hiddenColumns={prefs.hiddenColumns}
          defaultHidden={defaultPrefs.hiddenColumns}
          onApply={(view) => {
            setPrefs({ ...prefs, hiddenColumns: [...view.hiddenColumns] });
            onStateChange({ ...state, ...view.state, cursor: null });
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="secondary"
                size="sm"
                iconLeft={<Columns3 />}
                className="max-md:hidden"
              >
                {t("columns")}
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t("visibleColumns")}</DropdownMenuLabel>
              {hideableCols.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.id}
                  checked={!prefs.hiddenColumns.includes(c.id)}
                  onCheckedChange={(v) => toggleHidden(c.id, !!v)}
                  closeOnClick={false}
                >
                  {c.header}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {selectable && selectedIds.length > 0 ? (
        <div
          role="region"
          aria-label={t("bulkActions")}
          className="flex flex-wrap items-center gap-2 border-b border-border bg-primary-subtle px-4 py-2"
        >
          <span className="text-label text-text">
            {t("selected", { count: selectedIds.length })}
          </span>
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {actions.map((a) => (
              <Button
                key={a.id}
                size="sm"
                variant={a.tone === "danger" ? "danger" : "secondary"}
                iconLeft={a.icon}
                onClick={() => a.onRun(selectedIds)}
              >
                {a.label}
              </Button>
            ))}
          </div>
          <Button size="sm" variant="ghost" iconLeft={<X />} onClick={() => setRowSelection({})}>
            {t("clearSelection")}
          </Button>
        </div>
      ) : null}

      {body ?? (
        <>
          {/* Focusable so keyboard users can scroll a wide table without links in it (WCAG 2.1.1). */}
          <div
            className="max-h-table overflow-auto max-md:hidden"
            tabIndex={0}
            role="region"
            aria-label={label}
          >
            <table aria-label={label} className="w-full border-collapse text-table">
              <thead className="sticky top-0 z-10 bg-surface-muted shadow-sticky">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((h) => {
                      const meta = h.column.columnDef.meta as ColumnMeta | undefined;
                      const col = meta?.col;
                      const sortable = meta?.sortable;
                      return (
                        <th
                          key={h.id}
                          scope="col"
                          aria-sort={sortable ? ariaSort(h.column.id) : undefined}
                          className={cn(
                            "h-control-md px-3 text-table-head whitespace-nowrap text-text-muted first:ps-4 last:pe-4",
                            col?.align === "end" ? "text-end" : "text-start",
                            h.column.id === "__select" && "w-10",
                          )}
                        >
                          {sortable ? (
                            <SortButton
                              title={t(singleSort ? "sortHintSingle" : "sortHint")}
                              direction={ariaSort(h.column.id)}
                              rank={sortRank(h.column.id)}
                              align={col?.align}
                              onClick={(e) =>
                                onStateChange(
                                  toggleSort(state, h.column.id, e.shiftKey && !singleSort),
                                )
                              }
                            >
                              {flexRender(h.column.columnDef.header, h.getContext())}
                            </SortButton>
                          ) : (
                            flexRender(h.column.columnDef.header, h.getContext())
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => {
                  const tone = rowTone?.(row.original);
                  return (
                    <tr
                      key={row.id}
                      data-selected={row.getIsSelected() || undefined}
                      onClick={rowHref ? onRowClick : undefined}
                      className={cn(
                        "border-t border-border transition-colors data-selected:bg-primary-subtle",
                        rowHref
                          ? "group/row cursor-pointer focus-within:bg-primary-subtle hover:bg-primary-subtle"
                          : "hover:bg-surface-hover",
                        rowH,
                      )}
                    >
                      {row.getVisibleCells().map((cell, index) => {
                        const col = (cell.column.columnDef.meta as ColumnMeta | undefined)?.col;
                        const isTitle = col && titleCol && col.id === titleCol.id;
                        return (
                          <td
                            key={cell.id}
                            data-row-tone={(index === 0 && tone) || undefined}
                            className={cn(
                              "px-3 py-1 text-text first:ps-4 last:pe-4",
                              index === 0 && tone && ROW_TONE_BAR[tone],
                              col?.align === "end" && "text-end numeric",
                              (col?.nowrap || col?.align === "end") && "whitespace-nowrap",
                              col?.className,
                            )}
                          >
                            {isTitle
                              ? renderTitle(row.original, false)
                              : flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul aria-label={label} className="flex flex-col divide-y divide-border md:hidden">
            {items.map((row) => {
              const id = getRowId(row);
              const pick = (role: DataTableColumn<T>["card"]) =>
                columns.filter(
                  (c) => (c.card ?? "meta") === role && visibleCols.some((v) => v.id === c.id),
                );
              const tone = rowTone?.(row);
              return (
                <li
                  key={id}
                  data-row-tone={tone}
                  className={cn(
                    "flex flex-col gap-1.5 px-4 py-3",
                    tone && ROW_TONE_BAR[tone],
                    rowHref &&
                      "group/row relative focus-within:bg-primary-subtle hover:bg-primary-subtle [&_:is(a,button,input,select,textarea,summary,label,[role=button],[role=checkbox],[role=switch],[role=combobox],[role=link],[tabindex='0']):not([data-row-link])]:relative [&_:is(a,button,input,select,textarea,summary,label,[role=button],[role=checkbox],[role=switch],[role=combobox],[role=link],[tabindex='0']):not([data-row-link])]:z-1",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-body">{renderTitle(row, true)}</span>
                      {pick("subtitle").map((c) => (
                        <span key={c.id} className="text-secondary text-text-muted">
                          {c.cell(row)}
                        </span>
                      ))}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {pick("badge").map((c) => (
                        <span key={c.id}>{c.cell(row)}</span>
                      ))}
                    </div>
                  </div>
                  {pick("meta").filter((c) => c.id !== titleCol?.id).length ? (
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                      {pick("meta")
                        .filter((c) => c.id !== titleCol?.id)
                        .map((c) => (
                          <div key={c.id} className="flex min-w-0 flex-col">
                            <dt className="text-secondary text-text-subtle">{c.header}</dt>
                            <dd
                              className={cn(
                                "truncate text-table text-text",
                                c.align === "end" && "numeric",
                              )}
                            >
                              {c.cell(row)}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {status === "ready" && items.length > 0 ? (
        <div className="border-t border-border px-4 py-2.5">
          <Pagination
            nextCursor={page?.nextCursor ?? null}
            isFirstPage={page?.first ?? true}
            onNext={(c) => onStateChange(withCursor(state, c))}
            onFirst={() => onStateChange(withCursor(state, null))}
            summary={summary}
          />
        </div>
      ) : null}
    </div>
  );
}
