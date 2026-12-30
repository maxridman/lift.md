"use client";

import { KeyRound, MailPlus, MonitorX, Pencil, UserCheck, UserX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { PermissionCode, RoleCode } from "@/platform/actor";
import {
  announceSaved,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  PageHeader,
  Select,
  StatusBadge,
  useProblem,
  useToast,
} from "@/ui";

import {
  deactivateUserAction,
  forgetTrustedDevicesAction,
  reactivateUserAction,
  resendSetPasswordLinkAction,
  sendPasswordResetAction,
  setUserRoleAction,
} from "../actions";
import { EditUserDrawer } from "./edit-user-drawer";
import { PermissionMatrix } from "./permission-matrix";
import { SessionsCard, type SessionView } from "./sessions-card";
import type { RoleOption } from "./role-option";
import { UserPhotoEditor } from "./user-photo-editor";

/** Serializable user detail (dates as ISO strings) handed from the server page. */
export interface UserDetailView {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  image: string | null;
  role: RoleCode;
  locale: "ro" | "ru" | "en";
  status: "active" | "invited" | "deactivated";
  createdAt: string;
  /** Their linked Telegram account; "none" when not linked, null when the reader may not see it. */
  telegram: { tgName: string | null; tgUsername: string | null; linkedAt: string } | "none" | null;
  roleDefaults: PermissionCode[];
  effective: PermissionCode[];
  overrides: {
    permission: PermissionCode;
    effect: "grant" | "revoke";
    reason: string | null;
    lastDay: string | null;
    active: boolean;
    createdByName: string | null;
  }[];
}

function TelegramLink({ telegram }: { telegram: NonNullable<UserDetailView["telegram"]> }) {
  const t = useTranslations("users");
  if (telegram === "none") return <Badge>{t("telegramNotLinked")}</Badge>;
  const account = telegram.tgUsername ? `@${telegram.tgUsername}` : telegram.tgName;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge tone="success">{t("telegramLinked")}</Badge>
      {account ? <span>{account}</span> : null}
      <span className="text-secondary text-text-muted">
        <DateText value={telegram.linkedAt} />
      </span>
    </span>
  );
}

export function UserDetailScreen({
  user,
  isSelf,
  roles,
  sessions,
  canEndSessions,
  canSetPhoto,
}: {
  user: UserDetailView;
  isSelf: boolean;
  roles: RoleOption[];
  sessions: SessionView[];
  canEndSessions: boolean;
  /** One's own page, or any for a Global Admin. */
  canSetPhoto: boolean;
}) {
  const t = useTranslations("users");
  const roleName = (code: string) => roles.find((r) => r.value === code)?.label ?? code;
  const tn = useTranslations("nav");
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pendingRole, setPendingRole] = useState<RoleCode | null>(null);
  const [confirm, setConfirm] = useState<"deactivate" | "forgetDevices" | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(
    action: () => Promise<{ ok: true } | { ok: false; problem: Parameters<typeof report>[0] }>,
    success: string,
  ) {
    setBusy(true);
    try {
      const result = await action();
      if (!result.ok) {
        report(result.problem);
        throw new Error(result.problem.code);
      }
      announceSaved();
      toast.add({ tone: "success", title: success });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={user.name}
        status={<StatusBadge domain="user" status={user.status} />}
        breadcrumbs={[
          { label: tn("groupAdmin") },
          { label: t("title"), href: "/admin/users" },
          { label: user.name },
        ]}
        actions={
          <>
            {user.status === "invited" ? (
              <Button
                variant="secondary"
                iconLeft={<MailPlus />}
                loading={busy}
                onClick={() =>
                  run(() => resendSetPasswordLinkAction({ userId: user.id }), t("resent")).catch(
                    () => undefined,
                  )
                }
              >
                {t("resend")}
              </Button>
            ) : null}
            {user.status === "active" && !isSelf ? (
              <Button
                variant="secondary"
                iconLeft={<KeyRound />}
                loading={busy}
                onClick={() =>
                  run(
                    () => sendPasswordResetAction({ userId: user.id }),
                    t("resetSent", { email: user.email }),
                  ).catch(() => undefined)
                }
              >
                {t("resetPassword")}
              </Button>
            ) : null}
            {user.status === "deactivated" ? (
              <Button
                variant="secondary"
                iconLeft={<UserCheck />}
                loading={busy}
                onClick={() =>
                  run(() => reactivateUserAction({ userId: user.id }), t("reactivated")).catch(
                    () => undefined,
                  )
                }
              >
                {t("reactivate")}
              </Button>
            ) : (
              <>
                {user.status === "active" ? (
                  <Button
                    data-guide="users.sign-out"
                    variant="secondary"
                    iconLeft={<MonitorX />}
                    onClick={() => setConfirm("forgetDevices")}
                  >
                    {t("forgetDevices")}
                  </Button>
                ) : null}
                <Button
                  data-guide="users.deactivate"
                  variant="secondary"
                  iconLeft={<UserX />}
                  onClick={() => setConfirm("deactivate")}
                >
                  {t("deactivate")}
                </Button>
              </>
            )}
            <Button variant="secondary" iconLeft={<Pencil />} onClick={() => setEditing(true)}>
              {t("edit")}
            </Button>
          </>
        }
      />
      <Card title={t("profile")}>
        <div className="mb-4 border-b border-border pb-4">
          <UserPhotoEditor
            userId={user.id}
            name={user.name}
            image={user.image}
            canChange={canSetPhoto}
          />
        </div>
        <DescriptionList
          items={[
            { label: t("email"), value: user.email },
            {
              label: t("phone"),
              value: user.phoneNumber ? <span className="numeric">{user.phoneNumber}</span> : "—",
            },
            ...(user.telegram
              ? [{ label: t("telegram"), value: <TelegramLink telegram={user.telegram} /> }]
              : []),
            { label: t("language"), value: t(`languages.${user.locale}`) },
            { label: t("created_at"), value: <DateText value={user.createdAt} /> },
            {
              label: t("role"),
              value: (
                <Select
                  aria-label={t("changeRole")}
                  className="w-64 max-w-full"
                  value={user.role}
                  disabled={user.status === "deactivated"}
                  options={roles}
                  onChange={(v) => v && v !== user.role && setPendingRole(v)}
                />
              ),
            },
          ]}
        />
      </Card>
      <SessionsCard userId={user.id} sessions={sessions} canEnd={canEndSessions} />
      <PermissionMatrix user={user} roleName={roleName(user.role)} isSelf={isSelf} />
      <EditUserDrawer open={editing} onOpenChange={setEditing} user={user} isSelf={isSelf} />
      <ConfirmDialog
        open={pendingRole !== null}
        onOpenChange={(open) => !open && setPendingRole(null)}
        title={pendingRole ? t("changeRoleTitle", { role: roleName(pendingRole) }) : ""}
        description={t("changeRoleBody")}
        confirmLabel={t("changeRole")}
        onConfirm={() =>
          run(() => setUserRoleAction({ userId: user.id, role: pendingRole }), t("roleChanged"))
        }
      />
      <ConfirmDialog
        guideId="users.sign-out-yes"
        open={confirm === "forgetDevices"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("forgetDevicesTitle", { name: user.name })}
        description={t(isSelf ? "forgetDevicesSelfBody" : "forgetDevicesBody")}
        confirmLabel={t("forgetDevices")}
        requireReason
        onConfirm={(reason) =>
          run(() => forgetTrustedDevicesAction({ userId: user.id, reason }), t("devicesForgotten"))
        }
      />
      <ConfirmDialog
        guideId="users.deactivate-yes"
        open={confirm === "deactivate"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("deactivateTitle", { name: user.name })}
        description={t("deactivateBody")}
        confirmLabel={t("deactivate")}
        tone="danger"
        requireReason
        onConfirm={(reason) =>
          run(() => deactivateUserAction({ userId: user.id, reason }), t("deactivated"))
        }
      />
    </>
  );
}
