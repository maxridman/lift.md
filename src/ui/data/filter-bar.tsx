"use client";
/*
 * Search (debounced 300 ms) plus filters, with chips for active filters.
 * Popovers on desktop; a bottom sheet with every filter on phones.
 * Works on TableState from data-table/state, so the URL stays the source of truth.
 */
import { ChevronDown, ListFilter, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatDate, type IsoDate } from "@/platform/dates";
import { cn } from "../lib/cn";
import { Button } from "../primitives/button";
import { Checkbox } from "../primitives/checkbox";
import { Drawer } from "../primitives/dialog";
import { Input } from "../primitives/input";
import { Popover, PopoverContent, PopoverTrigger } from "../primitives/popover";
import { RadioGroup } from "../primitives/radio-group";
import { DateRangePicker } from "../forms/date-range-picker";
import {
  activeFilterCount,
  resetFilters,
  withFilter,
  withQuery,
  type DateRangeValue,
  type FilterValue,
  type TableState,
} from "./data-table/state/table-state";

export type FilterDef =
  | {
      id: string;
      label: string;
      kind: "single" | "multi";
      options: readonly { value: string; label: string }[];
    }
  | { id: string; label: string; kind: "boolean"; trueLabel: string; falseLabel: string }
  | { id: string; label: string; kind: "dateRange"; fromLabel?: string; toLabel?: string };

export interface FilterBarProps {
  state: TableState;
  onStateChange: (state: TableState) => void;
  filters: readonly FilterDef[];
  searchPlaceholder: string;
  /** Extra controls on the right (e.g. a "New" button). */
  actions?: ReactNode;
}

export function describeFilter(def: FilterDef, value: FilterValue, yes = "", no = ""): string {
  if (def.kind === "boolean") return value === true ? def.trueLabel || yes : def.falseLabel || no;
  if (def.kind === "dateRange") {
    const r = value as DateRangeValue;
    return `${formatDate(r.from)} – ${r.to ? formatDate(r.to) : "…"}`;
  }
  const values = Array.isArray(value) ? value : [value as string];
  const labels = values.map((v) => def.options.find((o) => o.value === v)?.label ?? v);
  return labels.length > 2
    ? `${labels.slice(0, 2).join(", ")} +${labels.length - 2}`
    : labels.join(", ");
}

function FilterControl({
  def,
  value,
  onChange,
}: {
  def: FilterDef;
  value: FilterValue | undefined;
  onChange: (v: FilterValue | undefined) => void;
}) {
  const t = useTranslations("ui.filters");
  switch (def.kind) {
    case "multi": {
      const selected = new Set((value as string[] | undefined) ?? []);
      return (
        <div
          role="group"
          aria-label={def.label}
          className="flex max-h-72 flex-col gap-2 overflow-y-auto"
        >
          {def.options.map((o) => (
            <Checkbox
              key={o.value}
              label={o.label}
              checked={selected.has(o.value)}
              onCheckedChange={(checked) => {
                const next = new Set(selected);
                if (checked) next.add(o.value);
                else next.delete(o.value);
                onChange(next.size ? [...next] : undefined);
              }}
            />
          ))}
        </div>
      );
    }
    case "single":
      return (
        <RadioGroup
          aria-label={def.label}
          options={[{ value: "", label: t("any") }, ...def.options]}
          value={(value as string | undefined) ?? ""}
          onValueChange={(v) => onChange(v || undefined)}
        />
      );
    case "boolean":
      return (
        <RadioGroup
          aria-label={def.label}
          options={[
            { value: "", label: t("any") },
            { value: "1", label: def.trueLabel },
            { value: "0", label: def.falseLabel },
          ]}
          value={value === true ? "1" : value === false ? "0" : ""}
          onValueChange={(v) => onChange(v === "1" ? true : v === "0" ? false : undefined)}
        />
      );
    case "dateRange": {
      const r = value as DateRangeValue | undefined;
      return (
        <DateRangePicker
          fromLabel={def.fromLabel ?? t("from")}
          toLabel={def.toLabel ?? t("to")}
          value={{ from: (r?.from as IsoDate) ?? null, to: (r?.to as IsoDate) ?? null }}
          onChange={(next) => {
            if (!next.from) onChange(undefined);
            else if (!next.to || next.to > next.from) onChange({ from: next.from, to: next.to });
          }}
        />
      );
    }
  }
}

export function FilterBar({
  state,
  onStateChange,
  filters,
  searchPlaceholder,
  actions,
}: FilterBarProps) {
  const t = useTranslations("ui.filters");
  const [q, setQ] = useState(state.q);
  const [syncedQ, setSyncedQ] = useState(state.q);
  // Queries this box sent that may still be on their way back through the
  // URL. A slow search can return an older query after the user typed more;
  // adopting it would erase those letters.
  const [sent, setSent] = useState<readonly string[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  if (state.q !== syncedQ) {
    setSyncedQ(state.q);
    const i = sent.indexOf(state.q);
    if (i >= 0) {
      // Our own query came back: keep what the user has typed since.
      setSent(sent.slice(i + 1));
    } else {
      // Changed from outside (back/forward, reset): adopt it.
      setSent([]);
      setQ(state.q);
    }
  }

  useEffect(() => {
    if (q.trim() === latest.current.q) return;
    const id = setTimeout(() => {
      const next = withQuery(latest.current, q);
      setSent((s) => [...s.slice(-9), next.q]);
      onStateChange(next);
    }, 300);
    return () => clearTimeout(id);
  }, [q, onStateChange]);

  const set = (id: string, v: FilterValue | undefined) => onStateChange(withFilter(state, id, v));
  const count = activeFilterCount(state);
  const active = filters.filter((f) => state.filters[f.id] !== undefined);

  return (
    <div data-slot="filter-bar" className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-72">
          <Input
            type="search"
            size="sm"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            prefix={<Search />}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 max-md:hidden">
          {filters.map((f) => {
            const v = state.filters[f.id];
            return (
              <Popover key={f.id}>
                <PopoverTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="sm"
                      iconRight={<ChevronDown />}
                      className={cn(v !== undefined && "border-primary text-primary")}
                    >
                      {f.label}
                    </Button>
                  }
                />
                <PopoverContent
                  className={f.kind === "dateRange" ? "w-overlay max-w-md" : "min-w-56"}
                >
                  <FilterControl def={f} value={v} onChange={(nv) => set(f.id, nv)} />
                </PopoverContent>
              </Popover>
            );
          })}
        </div>
        <Button
          variant="secondary"
          size="sm"
          iconLeft={<ListFilter />}
          className="md:hidden"
          onClick={() => setSheetOpen(true)}
        >
          {count ? t("filtersCount", { count }) : t("filters")}
        </Button>
        {count > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => onStateChange(resetFilters(state))}>
            {t("reset")}
          </Button>
        ) : null}
        {actions ? <div className="ms-auto flex items-center gap-2">{actions}</div> : null}
      </div>

      {active.length ? (
        <ul aria-label={t("active")} className="flex flex-wrap gap-1.5">
          {active.map((f) => (
            <li key={f.id}>
              <span className="inline-flex h-6 items-center gap-1 rounded-full border border-border bg-surface-muted ps-2.5 pe-1 text-secondary text-text">
                <span className="text-text-muted">{f.label}:</span>
                {describeFilter(f, state.filters[f.id]!)}
                <button
                  type="button"
                  aria-label={t("remove", { name: f.label })}
                  onClick={() => set(f.id, undefined)}
                  className="flex size-5 items-center justify-center rounded-full text-text-subtle hover:bg-surface-hover hover:text-text"
                >
                  <X aria-hidden="true" className="size-3" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <Drawer
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        side="bottom"
        title={t("filters")}
        footer={
          <>
            <Button variant="ghost" onClick={() => onStateChange(resetFilters(state))}>
              {t("reset")}
            </Button>
            <Button onClick={() => setSheetOpen(false)}>{t("apply")}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {filters.map((f) => (
            <section key={f.id} className="flex flex-col gap-2">
              <h3 className="text-label text-text">{f.label}</h3>
              <FilterControl def={f} value={state.filters[f.id]} onChange={(nv) => set(f.id, nv)} />
            </section>
          ))}
        </div>
      </Drawer>
    </div>
  );
}
