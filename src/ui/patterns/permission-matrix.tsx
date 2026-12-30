"use client";
/*
 * PermissionMatrix (docs/UI-COMPONENTS.md): what differs from the role first,
 * then every permission by section, with a search, filter chips and a switch
 * per permission. The caller passes translated labels and handles the
 * actions; the server decides (hiding or disabling here is cosmetic). On a
 * phone the role and individual columns go, so nothing scrolls sideways.
 */
import { Check, Minus, ShieldAlert } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { DateText } from "../data/date-text";
import { cn } from "../lib/cn";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Switch } from "../primitives/checkbox";
import {
  type PermissionFilterLabels,
  type PermissionItem,
  PermissionSearch,
  type PermissionSection,
  PermissionSectionHead,
  usePermissionSections,
} from "./permission-sections";

export interface PermissionMatrixRow extends PermissionItem {
  /** Held only by an explicit grant, never through a role (ADR-061). */
  explicitOnly?: boolean;
  /** No action: the user's role fixes it (a Global Admin's permissions). */
  locked?: boolean;
  fromRole: boolean;
  override: {
    effect: "grant" | "revoke";
    active: boolean;
    /** The last day it applies, "YYYY-MM-DD" or an instant; null = until removed. */
    until: string | null;
    reason: string | null;
    by: string | null;
  } | null;
}

export type PermissionMatrixSection = PermissionSection<PermissionMatrixRow>;

export type PermissionMatrixAction = "grant" | "revoke" | "reset";

export interface PermissionMatrixLabels extends PermissionFilterLabels {
  search: string;
  /** Heads the list of individual grants and revokes. */
  differences: string;
  permission: ReactNode;
  fromRole: ReactNode;
  override: ReactNode;
  effective: ReactNode;
  yes: string;
  no: string;
  sensitive: string;
  explicitOnly?: string;
  granted: string;
  revoked: string;
  until: (date: ReactNode) => ReactNode;
  expired: string;
  by: (name: string) => string;
  /** How many of a section's permissions the user has. */
  count: (has: number, all: number) => string;
  /** How many of a section's permissions have an individual grant or revoke. */
  individual: (count: number) => string;
  /** The action that removes an individual grant or revoke. */
  reset: string;
  /** Nothing matches the search and filter. */
  none: string;
}

/**
 * What flipping a permission's switch does: remove the individual setting when
 * the role alone gives the wanted answer, else grant or revoke.
 */
export function permissionSwitchAction(row: PermissionMatrixRow): PermissionMatrixAction {
  const wanted = !row.effective;
  if (row.override?.active && row.fromRole === wanted) return "reset";
  return wanted ? "grant" : "revoke";
}

function YesNo({ value, labels }: { value: boolean; labels: PermissionMatrixLabels }) {
  const Icon = value ? Check : Minus;
  return (
    <span className={cn("inline-flex", value ? "text-success" : "text-text-subtle")}>
      <Icon aria-hidden="true" className="size-4" />
      <span className="sr-only">{value ? labels.yes : labels.no}</span>
    </span>
  );
}

type Setting = NonNullable<PermissionMatrixRow["override"]>;

function SettingBadge({ override, labels }: { override: Setting; labels: PermissionMatrixLabels }) {
  const grant = override.effect === "grant";
  return (
    <>
      <Badge tone={grant ? "success" : "danger"}>{grant ? labels.granted : labels.revoked}</Badge>
      {override.until ? (
        <span className="text-secondary text-text-muted">
          {override.active ? labels.until(<DateText value={override.until} />) : labels.expired}
        </span>
      ) : null}
    </>
  );
}

function SettingNote({ override, labels }: { override: Setting; labels: PermissionMatrixLabels }) {
  const note = [override.reason, override.by ? labels.by(override.by) : null].filter(Boolean);
  if (note.length === 0) return null;
  return <span className="text-secondary text-text-muted">{note.join(" · ")}</span>;
}

interface RowProps {
  row: PermissionMatrixRow;
  labels: PermissionMatrixLabels;
  disabled: boolean;
  onAction: (code: string, action: PermissionMatrixAction) => void;
}

function Differences({
  rows,
  labels,
  disabled,
  onAction,
}: Omit<RowProps, "row"> & { rows: readonly PermissionMatrixRow[] }) {
  return (
    <section aria-label={labels.differences} className="border-t border-border bg-primary-subtle">
      <h3 className="px-4 py-2 text-label font-semibold text-text">{labels.differences}</h3>
      <ul>
        {rows.map((row) => (
          <li
            key={row.code}
            data-permission-difference={row.code}
            className="flex items-center gap-3 border-t border-border px-4 py-2"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1 text-body text-text">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {row.label}
                {row.override ? <SettingBadge override={row.override} labels={labels} /> : null}
              </span>
              {row.override ? <SettingNote override={row.override} labels={labels} /> : null}
            </span>
            {row.locked ? null : (
              <Button
                size="sm"
                variant="secondary"
                disabled={disabled}
                aria-label={`${labels.reset}: ${row.label}`}
                onClick={() => onAction(row.code, "reset")}
              >
                {labels.reset}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Row({ row, labels, disabled, onAction }: RowProps) {
  const off = disabled || row.locked === true;
  return (
    <tr
      data-permission={row.code}
      data-effective={row.effective || undefined}
      className="border-t border-border"
    >
      <th scope="row" className="px-4 py-2 text-start font-normal text-text">
        <span className="flex flex-wrap items-center gap-2">
          {row.label}
          {row.sensitive ? (
            <Badge tone="warning">
              <ShieldAlert aria-hidden="true" className="size-3" />
              {labels.sensitive}
            </Badge>
          ) : null}
          {row.explicitOnly && labels.explicitOnly ? (
            <Badge tone="info">{labels.explicitOnly}</Badge>
          ) : null}
          {row.override ? (
            // The individual column is hidden on a phone; the reason is in the list on top.
            <span className="flex items-center gap-1.5 md:hidden">
              <SettingBadge override={row.override} labels={labels} />
            </span>
          ) : null}
        </span>
      </th>
      <td className="px-3 text-center max-md:hidden">
        <YesNo value={row.fromRole} labels={labels} />
      </td>
      <td className="px-3 py-2 max-md:hidden">
        {row.override ? (
          <span className="flex flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-1.5">
              <SettingBadge override={row.override} labels={labels} />
            </span>
            <SettingNote override={row.override} labels={labels} />
          </span>
        ) : (
          <span className="text-text-subtle">—</span>
        )}
      </td>
      <td className="px-4 text-end">
        <Switch
          checked={row.effective}
          disabled={off}
          aria-label={row.label}
          data-guide={row.effective || off ? undefined : "users.grant"}
          onCheckedChange={() => onAction(row.code, permissionSwitchAction(row))}
        />
      </td>
    </tr>
  );
}

const HEAD = "h-control-md px-3 text-table-head text-text-muted";

export function PermissionMatrix({
  sections,
  labels,
  onAction,
  disabled = false,
}: {
  sections: readonly PermissionMatrixSection[];
  labels: PermissionMatrixLabels;
  onAction: (code: string, action: PermissionMatrixAction) => void;
  disabled?: boolean;
}) {
  const list = usePermissionSections(sections);
  const differences = rowsOf(sections).filter((row) => row.override);
  const shared = { labels, disabled, onAction };

  // Saving can take away the row that had the focus (a removed difference, a
  // permission that left the filter): keep the focus here, not at the page top.
  const root = useRef<HTMLDivElement>(null);
  const shown = [...differences, ...rowsOf(list.visible)].map((row) => row.code).join();
  const before = useRef(shown);
  useEffect(() => {
    if (before.current === shown) return;
    before.current = shown;
    if (document.activeElement === document.body) root.current?.focus({ preventScroll: true });
  }, [shown]);

  return (
    <div ref={root} tabIndex={-1} className="outline-none">
      {differences.length > 0 ? <Differences rows={differences} {...shared} /> : null}
      <PermissionSearch
        className="border-t border-border px-4 py-3"
        query={list.query}
        onQueryChange={list.setQuery}
        searchLabel={labels.search}
        chips={{ filter: list.filter, onFilterChange: list.setFilter, labels }}
      />
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-table md:min-w-160">
          <thead className="bg-surface-muted max-md:sr-only">
            <tr>
              <th scope="col" className={cn(HEAD, "px-4 text-start")}>
                {labels.permission}
              </th>
              <th scope="col" className={cn(HEAD, "text-center max-md:hidden")}>
                {labels.fromRole}
              </th>
              <th scope="col" className={cn(HEAD, "text-start max-md:hidden")}>
                {labels.override}
              </th>
              <th scope="col" className={cn(HEAD, "px-4 text-end")}>
                {labels.effective}
              </th>
            </tr>
          </thead>
          {list.visible.map((section) => (
            <SectionBody
              key={section.id}
              section={section}
              counted={list.countedRows(section.id)}
              open={list.isOpen(section.id)}
              onToggle={list.filtering ? undefined : () => list.toggle(section.id)}
              {...shared}
            />
          ))}
        </table>
      </div>
      <p role="status" className="text-center text-body text-text-muted">
        {list.visible.length === 0 ? <span className="block p-card">{labels.none}</span> : null}
      </p>
    </div>
  );
}

const rowsOf = (sections: readonly PermissionMatrixSection[]) =>
  sections.flatMap((s) => s.subsections.flatMap((sub) => sub.rows));

function SectionBody({
  section,
  counted,
  open,
  onToggle,
  ...shared
}: Omit<RowProps, "row"> & {
  section: PermissionMatrixSection;
  /** The rows its head counts. */
  counted: readonly PermissionMatrixRow[];
  open: boolean;
  onToggle?: () => void;
}) {
  const { labels } = shared;
  const count = (rows: readonly PermissionMatrixRow[]) =>
    labels.count(rows.filter((r) => r.effective).length, rows.length);
  const individual = counted.filter((r) => r.override).length;
  // Subheads help in a long open section; among a few matches they are noise.
  const subheads = onToggle !== undefined && section.subsections.length > 1;
  const list = (rows: readonly PermissionMatrixRow[]) =>
    rows.map((row) => <Row key={row.code} row={row} {...shared} />);
  return (
    <>
      <tbody data-permission-section={section.id}>
        <tr className={cn("border-t border-border", !onToggle && "bg-surface-muted")}>
          <th scope="rowgroup" colSpan={4} className="p-0 text-start text-label text-text-muted">
            <PermissionSectionHead
              label={section.label}
              hint={section.hint}
              count={count(counted)}
              individual={individual > 0 ? labels.individual(individual) : null}
              open={open}
              onToggle={onToggle}
            />
          </th>
        </tr>
        {open && !subheads ? list(rowsOf([section])) : null}
      </tbody>
      {open && subheads
        ? section.subsections.map((sub) => (
            <tbody key={sub.id}>
              <tr className="border-t border-border bg-surface-muted">
                <th
                  scope="rowgroup"
                  colSpan={4}
                  className="px-4 py-1.5 text-start text-secondary font-semibold text-text-muted"
                >
                  <span className="flex justify-between gap-2">
                    {sub.label}
                    <span className="font-normal numeric">{count(sub.rows)}</span>
                  </span>
                </th>
              </tr>
              {list(sub.rows)}
            </tbody>
          ))
        : null}
    </>
  );
}
