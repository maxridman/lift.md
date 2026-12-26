"use client";
/*
 * PermissionMatrix (docs/UI-COMPONENTS.md): permissions grouped by module,
 * with what the role gives, the individual override and the result. The
 * caller passes translated labels and handles the actions; the server
 * decides (hiding or disabling here is cosmetic).
 */
import { Check, Minus, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";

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
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-160 border-collapse text-table">
        <thead className="bg-surface-muted">
          <tr>
            <th
              scope="col"
              className="h-control-md px-3 ps-4 text-start text-table-head text-text-muted"
            >
              {labels.permission}
            </th>
            <th scope="col" className="px-3 text-center text-table-head text-text-muted">
              {labels.fromRole}
            </th>
            <th scope="col" className="px-3 text-start text-table-head text-text-muted">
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
          <tbody key={group.id}>
            <tr className="border-t border-border bg-surface-muted/50">
              <th
                scope="rowgroup"
                colSpan={5}
                className="px-3 py-1.5 ps-4 text-start text-label text-text-muted"
              >
                {group.label}
              </th>
            </tr>
            {group.rows.map((row) => {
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
                    <span className="block text-secondary text-text-subtle">{row.code}</span>
                  </th>
                  <td className="px-3 text-center">
                    <YesNo value={row.fromRole} labels={labels} />
                  </td>
                  <td className="px-3 py-2">
                    {row.override ? (
                      <span className="flex flex-col gap-0.5">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={row.override.effect === "grant" ? "success" : "danger"}>
                            {row.override.effect === "grant" ? labels.granted : labels.revoked}
                          </Badge>
                          {row.override.until ? (
                            <span
                              className={cn(
                                "text-secondary",
                                row.override.active ? "text-text-muted" : "text-text-subtle",
                              )}
                            >
                              {row.override.active
                                ? labels.until(<DateText value={row.override.until} />)
                                : labels.expired}
                            </span>
                          ) : null}
                        </span>
                        <span className="text-secondary text-text-muted">
                          {[
                            row.override.reason,
                            row.override.by ? labels.by(row.override.by) : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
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
