"use client";
/*
 * The shared parts of the permission lists on the user and role pages: the
 * sections of the left menu, folded, with a search and optional chips over
 * them (docs/UI-COMPONENTS.md, Max 2026-12-30).
 */
import { ChevronDown, Search } from "lucide-react";
import { useState } from "react";

import { cn } from "../lib/cn";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";

export interface PermissionItem {
  code: string;
  label: string;
  sensitive: boolean;
  effective: boolean;
}

export interface PermissionSubsection<Row extends PermissionItem> {
  id: string;
  label: string;
  rows: readonly Row[];
}

export interface PermissionSection<Row extends PermissionItem> {
  id: string;
  label: string;
  /** What the section holds, in a few words. */
  hint: string;
  subsections: readonly PermissionSubsection<Row>[];
}

export const PERMISSION_FILTERS = ["all", "has", "hasNot", "sensitive"] as const;
export type PermissionFilter = (typeof PERMISSION_FILTERS)[number];

export interface PermissionFilterLabels {
  /** Names the group of chips. */
  filterLabel: string;
  filters: Record<PermissionFilter, string>;
}

const PASSES: Record<PermissionFilter, (row: PermissionItem) => boolean> = {
  all: () => true,
  has: (row) => row.effective,
  hasNot: (row) => !row.effective,
  sensitive: (row) => row.sensitive,
};

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The sections with only the rows that match every word and the filter; empty ones go. */
export function filterPermissionSections<Row extends PermissionItem>(
  sections: readonly PermissionSection<Row>[],
  query: string,
  filter: PermissionFilter,
): PermissionSection<Row>[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return sections
    .map((section) => ({
      ...section,
      subsections: section.subsections
        .map((sub) => ({
          ...sub,
          rows: sub.rows.filter((row) => {
            const text = fold(`${row.label} ${row.code} ${section.label} ${sub.label}`);
            return PASSES[filter](row) && words.every((word) => text.includes(word));
          }),
        }))
        .filter((sub) => sub.rows.length > 0),
    }))
    .filter((section) => section.subsections.length > 0);
}

/** Search, chips and which sections are unfolded. While searching or filtering, all matches show. */
export function usePermissionSections<Row extends PermissionItem>(
  sections: readonly PermissionSection<Row>[],
) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PermissionFilter>("all");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const filtering = query.trim() !== "" || filter !== "all";
  // The heads count the whole section, or its sensitive permissions under that
  // chip: counting the matches of "Has" would always say "all of them".
  const counted =
    filter === "sensitive" ? filterPermissionSections(sections, "", filter) : sections;
  return {
    query,
    setQuery,
    filter,
    setFilter,
    filtering,
    visible: filtering ? filterPermissionSections(sections, query, filter) : sections,
    countedRows: (id: string) =>
      counted.filter((s) => s.id === id).flatMap((s) => s.subsections.flatMap((sub) => sub.rows)),
    isOpen: (id: string) => filtering || open.has(id),
    toggle: (id: string) =>
      setOpen((now) =>
        now.has(id) ? new Set([...now].filter((x) => x !== id)) : new Set([...now, id]),
      ),
  };
}

export function PermissionSearch({
  query,
  onQueryChange,
  searchLabel,
  chips,
  className,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  searchLabel: string;
  /** Leave out for the search alone. */
  chips?: {
    filter: PermissionFilter;
    onFilterChange: (filter: PermissionFilter) => void;
    labels: PermissionFilterLabels;
  };
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <div className="w-full sm:w-72">
        <Input
          type="search"
          size="sm"
          aria-label={searchLabel}
          placeholder={searchLabel}
          prefix={<Search />}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
      </div>
      {chips ? (
        <div role="group" aria-label={chips.labels.filterLabel} className="flex flex-wrap gap-1.5">
          {PERMISSION_FILTERS.map((id) => (
            <Button
              key={id}
              size="sm"
              variant={chips.filter === id ? "primary" : "secondary"}
              aria-pressed={chips.filter === id}
              className="rounded-full"
              onClick={() => chips.onFilterChange(id)}
            >
              {chips.labels.filters[id]}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A section's name, what it holds and its counts; a button unless `onToggle` is left out. */
export function PermissionSectionHead({
  label,
  hint,
  count,
  individual,
  open,
  onToggle,
}: {
  label: string;
  hint: string;
  count: string;
  individual?: string | null;
  open: boolean;
  /** Left out while a search or filter shows the matches without folding. */
  onToggle?: () => void;
}) {
  const badge = individual ? <Badge tone="info">{individual}</Badge> : null;
  const total = <span className="ms-auto shrink-0 font-normal numeric">{count}</span>;
  if (!onToggle) {
    return (
      <span className="flex items-center gap-2 px-4 py-2">
        {label}
        {badge}
        {total}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-guide="users.permission-group"
      aria-expanded={open}
      onClick={onToggle}
      className="flex min-h-touch w-full cursor-pointer items-center gap-3 px-4 py-2 text-start hover:bg-surface-hover"
    >
      <ChevronDown
        aria-hidden="true"
        className={cn("size-4 shrink-0 transition-transform", !open && "-rotate-90")}
      />
      <span className="flex min-w-0 flex-col">
        <span className="flex flex-wrap items-center gap-2 text-text">
          {label}
          {badge}
        </span>
        <span className="text-secondary font-normal">{hint}</span>
      </span>
      {total}
    </button>
  );
}
