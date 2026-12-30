"use client";
/*
 * PermissionMatrix (docs/UI-COMPONENTS.md): permissions grouped by module,
 * with what the role gives, the individual override and the result. The
 * caller passes translated labels and handles the actions; the server
 * decides (hiding or disabling here is cosmetic). Each group is folded under
 * its name, which says how many the user has (Max 2026-12-30). On a phone the
 * role column goes and the individual setting moves under the name, so nothing scrolls sideways.
 */
import { Check, ChevronDown, Minus, ShieldAlert } from "lucide-react";
import { type ReactNode, useState } from "react";

import { DateText } from "../data/date-text";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { cn } from "../lib/cn";

export interface PermissionMatrixRow {
  code: string;
  label: string;
  sensitive: boolean;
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
  effective: boolean;
}

export interface PermissionMatrixGroup {
  id: string;
  label: string;
  rows: readonly PermissionMatrixRow[];
}

export type PermissionMatrixAction = "grant" | "revoke" | "reset";

export interface PermissionMatrixLabels {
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
  /** How many of a group's permissions the user has. */
  count: (has: number, all: number) => string;
  /** How many of a group's permissions have an individual grant or revoke. */
  individual: (count: number) => string;
  action: Record<PermissionMatrixAction, string>;
}

function YesNo({ value, labels }: { value: boolean; labels: PermissionMatrixLabels }) {
  return value ? (
    <span className="inline-flex items-center gap-1 text-success">
      <Check aria-hidden="true" className="size-4" />
      <span className="sr-only">{labels.yes}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-text-subtle">
      <Minus aria-hidden="true" className="size-4" />
      <span className="sr-only">{labels.no}</span>
    </span>
  );
}

function Override({
  override,
  labels,
}: {
  override: NonNullable<PermissionMatrixRow["override"]>;
  labels: PermissionMatrixLabels;
}) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <Badge tone={override.effect === "grant" ? "success" : "danger"}>
          {override.effect === "grant" ? labels.granted : labels.revoked}
        </Badge>
        {override.until ? (
          <span
            className={cn(
              "text-secondary",
              override.active ? "text-text-muted" : "text-text-subtle",
            )}
          >
            {override.active ? labels.until(<DateText value={override.until} />) : labels.expired}
          </span>
        ) : null}
      </span>
      <span className="text-secondary text-text-muted">
        {[override.reason, override.by ? labels.by(override.by) : null].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}

function GroupToggle({
  group,
  labels,
  open,
  onToggle,
}: {
  group: PermissionMatrixGroup;
  labels: PermissionMatrixLabels;
  open: boolean;
  onToggle: () => void;
}) {
  const has = group.rows.filter((r) => r.effective).length;
  const individual = group.rows.filter((r) => r.override).length;
  return (
    <button
      type="button"
      data-guide="users.permission-group"
      aria-expanded={open}
      onClick={onToggle}
      className="flex min-h-touch w-full cursor-pointer items-center gap-2 px-3 ps-4 text-start hover:bg-surface-hover"
    >
      <ChevronDown
        aria-hidden="true"
        className={cn("size-4 shrink-0 transition-transform", !open && "-rotate-90")}
      />
      <span className="text-text">{group.label}</span>
      <span className="font-normal numeric">{labels.count(has, group.rows.length)}</span>
      {individual > 0 ? <Badge tone="info">{labels.individual(individual)}</Badge> : null}
    </button>
  );
}

export function PermissionMatrix({
  groups,
  labels,
  onAction,
  disabled,
}: {
  groups: readonly PermissionMatrixGroup[];
  labels: PermissionMatrixLabels;
  onAction: (code: string, action: PermissionMatrixAction) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((now) =>
      now.has(id) ? new Set([...now].filter((x) => x !== id)) : new Set([...now, id]),
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-table md:min-w-160">
        <thead className="bg-surface-muted">
          <tr>
            <th
              scope="col"
              className="h-control-md px-3 ps-4 text-start text-table-head text-text-muted"
            >
              {labels.permission}
            </th>
            <th
              scope="col"
              className="px-3 text-center text-table-head text-text-muted max-md:hidden"
            >
              {labels.fromRole}
            </th>
            <th
              scope="col"
              className="px-3 text-start text-table-head text-text-muted max-md:hidden"
            >
              {labels.override}
            </th>
            <th scope="col" className="px-3 text-center text-table-head text-text-muted">
              {labels.effective}
            </th>
            <th scope="col" className="px-3 pe-4">
              <span className="sr-only">{labels.action.grant}</span>
            </th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.id} data-permission-group={group.id}>
            <tr className="border-t border-border bg-surface-muted/50">
              <th
                scope="rowgroup"
                colSpan={5}
                className="p-0 text-start text-label text-text-muted"
              >
                <GroupToggle
                  group={group}
                  labels={labels}
                  open={open.has(group.id)}
                  onToggle={() => toggle(group.id)}
                />
              </th>
            </tr>
            {(open.has(group.id) ? group.rows : []).map((row) => {
              const action: PermissionMatrixAction = row.override
                ? "reset"
                : row.effective
                  ? "revoke"
                  : "grant";
              return (
                <tr
                  key={row.code}
                  data-permission={row.code}
                  data-effective={row.effective || undefined}
                  className="border-t border-border"
                >
                  <th scope="row" className="px-3 py-2 ps-4 text-start font-normal text-text">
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
                    </span>
                    <span className="block text-secondary wrap-anywhere text-text-subtle">
                      {row.code}
                    </span>
                    {row.override ? (
                      <span className="mt-1 block md:hidden">
                        <Override override={row.override} labels={labels} />
                      </span>
                    ) : null}
                  </th>
                  <td className="px-3 text-center max-md:hidden">
                    <YesNo value={row.fromRole} labels={labels} />
                  </td>
                  <td className="px-3 py-2 max-md:hidden">
                    {row.override ? (
                      <Override override={row.override} labels={labels} />
                    ) : (
                      <span className="text-text-subtle">—</span>
                    )}
                  </td>
                  <td className="px-3 text-center">
                    <YesNo value={row.effective} labels={labels} />
                  </td>
                  <td className="px-3 pe-4 text-end whitespace-nowrap">
                    {row.locked ? null : (
                      <Button
                        size="sm"
                        variant={action === "revoke" ? "ghost" : "secondary"}
                        disabled={disabled}
                        data-guide={action === "grant" ? "users.grant" : undefined}
                        aria-label={`${labels.action[action]}: ${row.label}`}
                        onClick={() => onAction(row.code, action)}
                      >
                        {labels.action[action]}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
