"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { type PermissionCode } from "@/platform/actor";
import {
  Badge,
  Checkbox,
  type PermissionItem,
  PermissionSearch,
  type PermissionSection,
  PermissionSectionHead,
  usePermissionSections,
} from "@/ui";

import { permissionKey, rolePermissionsBySection } from "./permission-groups";

interface RoleRow extends PermissionItem {
  code: PermissionCode;
}

/** A role's permissions by the same sections as on the user page, with a tick box each. */
export function RolePermissions({
  chosen,
  base,
  sensitive,
  readOnly,
  onToggle,
}: {
  chosen: ReadonlySet<PermissionCode>;
  /** Every role has these: ticked and disabled. */
  base: ReadonlySet<PermissionCode>;
  sensitive: ReadonlySet<PermissionCode>;
  readOnly: boolean;
  onToggle: (code: PermissionCode, on: boolean) => void;
}) {
  const t = useTranslations("roleAdmin");
  const tu = useTranslations("users");
  const tp = useTranslations("permissions");
  const ts = useTranslations("permissionSections");
  const tb = useTranslations("permissionSubsections");
  const tf = useTranslations("permissionFilter");

  const sections = useMemo<PermissionSection<RoleRow>[]>(
    () =>
      rolePermissionsBySection().map(({ id, subsections }) => ({
        id,
        label: ts(`${id}.name`),
        hint: ts(`${id}.hint`),
        subsections: subsections.map((sub) => ({
          id: sub.id,
          label: tb(sub.id),
          rows: sub.codes.map((code) => ({
            code,
            label: tp(permissionKey(code)),
            sensitive: sensitive.has(code),
            effective: chosen.has(code),
          })),
        })),
      })),
    [chosen, sensitive, tp, ts, tb],
  );
  const list = usePermissionSections(sections);
  const count = (rows: readonly RoleRow[]) =>
    tu("permissionCount", { has: rows.filter((r) => r.effective).length, all: rows.length });

  return (
    <div>
      <PermissionSearch
        className="px-card py-4"
        query={list.query}
        onQueryChange={list.setQuery}
        searchLabel={tf("search")}
      />
      {list.visible.map((section) => {
        const open = list.isOpen(section.id);
        return (
          <section
            key={section.id}
            aria-label={section.label}
            data-permission-section={section.id}
            className="border-t border-border"
          >
            <h3 className="text-label text-text-muted">
              <PermissionSectionHead
                label={section.label}
                hint={section.hint}
                count={count(list.countedRows(section.id))}
                open={open}
                onToggle={list.filtering ? undefined : () => list.toggle(section.id)}
              />
            </h3>
            {open ? (
              <div className="flex flex-col gap-field px-card pt-1 pb-4">
                {section.subsections.map((sub) => (
                  <fieldset key={sub.id}>
                    <legend className="mb-2 text-secondary font-semibold text-text-muted">
                      {sub.label}
                    </legend>
                    <div className="grid gap-x-section gap-y-2 md:grid-cols-2">
                      {sub.rows.map((row) => (
                        <div
                          key={row.code}
                          className="flex items-start gap-2"
                          data-permission={row.code}
                        >
                          <Checkbox
                            checked={row.effective}
                            disabled={readOnly || base.has(row.code)}
                            onCheckedChange={(on) => onToggle(row.code, on === true)}
                            label={row.label}
                            description={base.has(row.code) ? t("base") : undefined}
                          />
                          {row.sensitive ? <Badge tone="warning">{t("sensitive")}</Badge> : null}
                        </div>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            ) : null}
          </section>
        );
      })}
      <p role="status" className="text-center text-body text-text-muted">
        {list.visible.length === 0 ? <span className="block p-card">{tf("none")}</span> : null}
      </p>
    </div>
  );
}
