"use client";

import { useNow, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { PERMISSION_CODES, type PermissionCode } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import {
  announceSaved,
  Alert,
  Button,
  ConfirmDialog,
  DateInput,
  Dialog,
  Field,
  FoldCard,
  PermissionMatrix as Matrix,
  type PermissionMatrixAction,
  type PermissionMatrixGroup,
  Textarea,
  useProblem,
  useToast,
} from "@/ui";

import { removePermissionOverrideAction, setPermissionOverrideAction } from "../actions";
import { GLOBAL_ADMIN, isExplicitOnly, SENSITIVE_PERMISSIONS } from "../catalog";
import type { UserDetailView } from "./user-detail-screen";
import { GROUP_ORDER } from "./permission-groups";

export function PermissionMatrix({ user, isSelf }: { user: UserDetailView; isSelf: boolean }) {
  const t = useTranslations("users");
  const tp = useTranslations("permissions");
  const tg = useTranslations("permissionGroups");
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  const now = useNow();
  const [pending, setPending] = useState<{
    code: PermissionCode;
    action: PermissionMatrixAction;
  } | null>(null);
  const label = (code: string) => tp(code.replaceAll(".", "_"));

  const groups = useMemo<PermissionMatrixGroup[]>(() => {
    const defaults = new Set<string>(user.roleDefaults);
    const effective = new Set<string>(user.effective);
    const overrides = new Map(user.overrides.map((o) => [o.permission, o]));
    // A Global Admin's permissions come from code (ADR-045); only explicit-only
    // ones are granted by hand (ADR-061), and those can't be revoked.
    const isGlobal = user.role === GLOBAL_ADMIN;
    const byGroup = new Map<string, PermissionMatrixGroup["rows"][number][]>();
    for (const code of PERMISSION_CODES) {
      const group = code.split(".")[0]!;
      const o = overrides.get(code);
      const rows = byGroup.get(group) ?? [];
      rows.push({
        code,
        label: label(code),
        sensitive: SENSITIVE_PERMISSIONS.includes(code),
        explicitOnly: isExplicitOnly(code),
        locked: isExplicitOnly(code) ? !o && isSelf : isGlobal,
        fromRole: defaults.has(code),
        effective: effective.has(code),
        override: o
          ? {
              effect: o.effect,
              active: o.active,
              until: o.lastDay,
              reason: o.reason,
              by: o.createdByName,
            }
          : null,
      });
      byGroup.set(group, rows);
    }
    return GROUP_ORDER.filter((g) => byGroup.has(g)).map((g) => ({
      id: g,
      label: tg(g),
      rows: byGroup.get(g)!,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isSelf, tp, tg]);

  async function save(run: () => ReturnType<typeof setPermissionOverrideAction>) {
    const result = await run();
    if (!result.ok) {
      report(result.problem);
      throw new Error(result.problem.code);
    }
    announceSaved();
    toast.add({ tone: "success", title: t("permissionSaved") });
    setPending(null);
    router.refresh();
  }

  const rows = groups.flatMap((g) => g.rows);
  const individual = (count: number) => t("individualCount", { count });
  const changed = rows.filter((r) => r.override).length;
  const has = t("permissionCount", {
    has: rows.filter((r) => r.effective).length,
    all: rows.length,
  });

  return (
    <FoldCard
      title={t("permissionsTitle")}
      description={changed > 0 ? `${has} · ${individual(changed)}` : has}
      padding="none"
      guideId="users.permissions"
    >
      <p className="px-card pb-4 text-secondary text-text-muted">{t("permissionsIntro")}</p>
      <Matrix
        groups={groups}
        disabled={user.status === "deactivated"}
        onAction={(code, action) => setPending({ code: code as PermissionCode, action })}
        labels={{
          permission: t("permission"),
          fromRole: t("fromRole"),
          override: t("override"),
          effective: t("effective"),
          yes: t("yes"),
          no: t("no"),
          sensitive: t("sensitive"),
          explicitOnly: t("explicitOnly"),
          granted: t("granted"),
          revoked: t("revoked"),
          until: (date) => t.rich("until", { date: () => date }),
          expired: t("expired"),
          by: (name) => t("by", { name }),
          count: (n, all) => t("permissionCount", { has: n, all }),
          individual,
          action: { grant: t("grant"), revoke: t("revoke"), reset: t("removeOverride") },
        }}
      />
      {pending && pending.action !== "reset" ? (
        <OverrideDialog
          key={`${pending.code}:${pending.action}`}
          permissionLabel={label(pending.code)}
          effect={pending.action}
          sensitive={SENSITIVE_PERMISSIONS.includes(pending.code)}
          selfWarning={isSelf && pending.code === "identity.user.manage"}
          today={todayInChisinau(now)}
          onClose={() => setPending(null)}
          onSubmit={(reason, expiresOn) =>
            save(() =>
              setPermissionOverrideAction({
                userId: user.id,
                permission: pending.code,
                effect: pending.action,
                reason,
                expiresOn,
              }),
            )
          }
        />
      ) : null}
      <ConfirmDialog
        open={pending?.action === "reset"}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending ? t("removeTitle", { permission: label(pending.code) }) : ""}
        description={t("removeBody")}
        confirmLabel={t("removeOverride")}
        askReason
        onConfirm={(reason) =>
          pending
            ? save(() =>
                removePermissionOverrideAction({
                  userId: user.id,
                  permission: pending.code,
                  reason,
                }),
              )
            : undefined
        }
      />
    </FoldCard>
  );
}

function OverrideDialog({
  permissionLabel,
  effect,
  sensitive,
  selfWarning,
  today,
  onClose,
  onSubmit,
}: {
  permissionLabel: string;
  effect: "grant" | "revoke";
  sensitive: boolean;
  selfWarning: boolean;
  today: string;
  onClose: () => void;
  onSubmit: (reason: string | null, expiresOn: string | null) => Promise<void>;
}) {
  const t = useTranslations("users");
  const tu = useTranslations("ui");
  const [reason, setReason] = useState("");
  const [expiresOn, setExpiresOn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(reason.trim() || null, expiresOn);
    } catch {
      // stays open; the error was shown
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      size="sm"
      title={t(effect === "grant" ? "grantTitle" : "revokeTitle", { permission: permissionLabel })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {tu("cancel")}
          </Button>
          <Button
            data-guide="users.grant-save"
            variant={effect === "revoke" ? "danger" : "primary"}
            loading={busy}
            onClick={submit}
          >
            {t(effect)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-field">
        {sensitive ? <Alert tone="warning">{t("sensitiveNote")}</Alert> : null}
        {selfWarning ? <Alert tone="warning">{t("selfWarning")}</Alert> : null}
        <Field label={t("reason")} hint={t("reasonHint")} optionalLabel={tu("optional")}>
          {(p) => (
            <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          )}
        </Field>
        <Field label={t("expiresOn")} hint={t("expiresHint")} optionalLabel={tu("optional")}>
          {(p) => <DateInput {...p} value={expiresOn} min={today} onChange={setExpiresOn} />}
        </Field>
      </div>
    </Dialog>
  );
}
