"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { useRouter } from "@/i18n/navigation";
import { type PermissionCode } from "@/platform/actor";
import {
  announceSaved,
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Select,
  useProblem,
  useToast,
} from "@/ui";

import { createRoleAction, deleteRoleAction, updateRoleAction } from "../actions";
import { SESSION_CLASSES, type SessionClass } from "../engine/session-policy";
import { permissionKey, permissionsByGroup } from "./permission-groups";

/** What the role page hands the editor; `role` is null for a new role (ADR-045). */
export interface RoleEditorProps {
  role: {
    code: string;
    label: string;
    isBuiltin: boolean;
    locked: boolean;
    sessionClass: SessionClass;
    names: { ro: string; ru: string; en: string } | null;
    permissions: PermissionCode[];
    userCount: number;
  } | null;
  /** Permissions every role keeps; shown ticked and disabled. */
  base: PermissionCode[];
  sensitive: PermissionCode[];
  /** The acting user's own role can't be edited by them. */
  isOwnRole: boolean;
}

type Names = { ro: string; ru: string; en: string };
const LANGS = ["ro", "ru", "en"] as const;
const NAME_KEYS = { ro: "nameRo", ru: "nameRu", en: "nameEn" } as const;

export function RoleEditor({ role, base, sensitive, isOwnRole }: RoleEditorProps) {
  const t = useTranslations("roleAdmin");
  const tn = useTranslations("nav");
  const tp = useTranslations("permissions");
  const tg = useTranslations("permissionGroups");
  const tu = useTranslations("ui");
  const te = useTranslations("errors");
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  const isNew = role === null;
  const readOnly = role?.locked === true || isOwnRole;
  const custom = isNew || !role.isBuiltin;

  const [names, setNames] = useState<Names>(role?.names ?? { ro: "", ru: "", en: "" });
  const [sessionClass, setSessionClass] = useState<SessionClass>(role?.sessionClass ?? "office");
  const [chosen, setChosen] = useState<Set<PermissionCode>>(
    new Set([...(role?.permissions ?? []), ...base]),
  );
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const baseSet = new Set(base);
  const sensitiveSet = new Set(sensitive);
  const namesOk = !custom || LANGS.every((l) => names[l].trim().length > 0);

  const toggle = (code: PermissionCode, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(code);
      else next.delete(code);
      return next;
    });

  const save = async () => {
    setTouched(true);
    if (!namesOk) return;
    setBusy(true);
    try {
      const permissions = [...chosen];
      const result = isNew
        ? await createRoleAction({ names, sessionClass, permissions })
        : await updateRoleAction({
            code: role.code,
            ...(custom ? { names } : {}),
            sessionClass,
            permissions,
          });
      if (!result.ok) {
        report(result.problem);
        return;
      }
      announceSaved();
      toast.add({ tone: "success", title: t(isNew ? "created" : "saved") });
      if (isNew && typeof result.data === "string") router.push(`/admin/roles/${result.data}`);
      else router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const title = isNew ? t("newTitle") : role.label;

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: tn("groupAdmin") },
          { label: t("title"), href: "/admin/roles" },
          { label: title },
        ]}
        actions={
          !isNew && custom && !readOnly ? (
            <Button
              data-guide="roles.delete"
              variant="danger"
              onClick={() => setDeleting(true)}
              disabled={busy}
            >
              {t("delete")}
            </Button>
          ) : null
        }
      />
      <div className="flex flex-col gap-section">
        {role?.locked ? <Alert tone="info" title={t("locked")} /> : null}
        {isOwnRole && !role?.locked ? <Alert tone="warning" title={t("selfNote")} /> : null}

        <Card title={t("namesTitle")}>
          {custom ? (
            <div className="grid gap-field md:grid-cols-3">
              {LANGS.map((l) => (
                <Field
                  key={l}
                  label={t(NAME_KEYS[l])}
                  required
                  error={touched && !names[l].trim() ? te("required") : undefined}
                >
                  {(p) => (
                    <Input
                      {...p}
                      lang={l}
                      maxLength={80}
                      value={names[l]}
                      disabled={readOnly}
                      invalid={touched && !names[l].trim()}
                      onChange={(e) => setNames((n) => ({ ...n, [l]: e.target.value }))}
                    />
                  )}
                </Field>
              ))}
            </div>
          ) : (
            <p className="text-secondary text-text-muted">{t("builtinName")}</p>
          )}
          <div className="mt-field max-w-md">
            <Field label={t("sessionClass")} required>
              {(p) => (
                <Select<SessionClass>
                  {...p}
                  value={sessionClass}
                  disabled={readOnly}
                  onChange={(v) => v && setSessionClass(v)}
                  options={SESSION_CLASSES.map((c) => ({
                    value: c,
                    label: t(`sessionClasses.${c}`),
                  }))}
                />
              )}
            </Field>
          </div>
        </Card>

        <Card
          data-guide="roles.permissions"
          title={t("permissionsTitle")}
          description={t("permissionsIntro")}
        >
          <div className="flex flex-col gap-section">
            {permissionsByGroup().map(({ group, codes }) => (
              <fieldset key={group} className="flex flex-col gap-2">
                <legend className="mb-2 text-label font-semibold">{tg(group)}</legend>
                {codes.map((code) => (
                  <div key={code} className="flex items-center gap-2" data-permission={code}>
                    <Checkbox
                      checked={chosen.has(code)}
                      disabled={readOnly || baseSet.has(code)}
                      onCheckedChange={(on) => toggle(code, on === true)}
                      label={tp(permissionKey(code))}
                      description={baseSet.has(code) ? t("base") : undefined}
                    />
                    {sensitiveSet.has(code) ? <Badge tone="warning">{t("sensitive")}</Badge> : null}
                  </div>
                ))}
              </fieldset>
            ))}
          </div>
        </Card>

        {readOnly ? null : (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => router.push("/admin/roles")} disabled={busy}>
              {tu("cancel")}
            </Button>
            <Button data-guide="roles.save" onClick={save} loading={busy}>
              {t(isNew ? "create" : "save")}
            </Button>
          </div>
        )}
      </div>
      {role && !isNew ? (
        <ConfirmDialog
          guideId="roles.delete-yes"
          open={deleting}
          onOpenChange={setDeleting}
          tone="danger"
          title={t("deleteTitle", { name: role.label })}
          description={t("deleteBody")}
          confirmLabel={t("delete")}
          onConfirm={async () => {
            const result = await deleteRoleAction({ code: role.code });
            if (!result.ok) {
              report(result.problem);
              throw new Error(result.problem.code);
            }
            announceSaved();
            toast.add({ tone: "success", title: t("deleted") });
            router.push("/admin/roles");
          }}
        />
      ) : null}
    </>
  );
}
