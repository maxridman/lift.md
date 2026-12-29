"use client";

import { LogOut, MonitorSmartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  announceSaved,
  Badge,
  Button,
  callAction,
  Card,
  ConfirmDialog,
  DateText,
  EmptyState,
  SortTh,
  useProblem,
  useRowSort,
  useToast,
} from "@/ui";

import { endUserSessionAction } from "../actions";

/** One active session, serialized for the client (dates as ISO strings). */
export interface SessionView {
  id: string;
  browser: string | null;
  os: string | null;
  viaTelegram: boolean;
  ipAddress: string | null;
  signedInAt: string;
  lastSeenAt: string;
  endsAt: string;
  current: boolean;
}

/** The user page's list of signed-in devices, each with an End button (Max 2026-12-29). */
export function SessionsCard({
  userId,
  sessions,
  canEnd,
}: {
  userId: string;
  sessions: SessionView[];
  /** False on a Global Admin's page for an admin without role rights: no End buttons. */
  canEnd: boolean;
}) {
  const t = useTranslations("users.sessions");
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  const [ending, setEnding] = useState<SessionView | null>(null);
  const device = (s: SessionView) => {
    if (s.viaTelegram) return t("telegram");
    const parts = [s.browser, s.os].filter(Boolean);
    return parts.length > 0 ? parts.join(", ") : t("unknown");
  };
  const { rows, by } = useRowSort(sessions, {
    device,
    ip: (s) => s.ipAddress ?? "",
    signedIn: (s) => s.signedInAt,
    lastSeen: (s) => s.lastSeenAt,
    ends: (s) => s.endsAt,
  });

  async function end(session: SessionView) {
    const result = await callAction(() => endUserSessionAction({ userId, sessionId: session.id }));
    if (!result.ok) {
      report(result.problem);
      // A session that ended meanwhile leaves the list.
      if (result.problem.code === "not_found") router.refresh();
      throw new Error(result.problem.code);
    }
    announceSaved();
    toast.add({ tone: "success", title: t("ended") });
    router.refresh();
  }

  return (
    <Card title={t("title")} description={t("hint")}>
      {sessions.length === 0 ? (
        <EmptyState icon={MonitorSmartphone} title={t("empty")} description={t("emptyHint")} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-table">
            <thead>
              <tr className="border-b border-border text-label text-text-muted">
                <SortTh {...by("device")} className="py-2 pe-4 font-medium">
                  {t("device")}
                </SortTh>
                <SortTh {...by("ip")} className="py-2 pe-4 font-medium">
                  {t("ip")}
                </SortTh>
                <SortTh {...by("signedIn")} className="py-2 pe-4 font-medium">
                  {t("signedIn")}
                </SortTh>
                <SortTh {...by("lastSeen")} className="py-2 pe-4 font-medium">
                  {t("lastSeen")}
                </SortTh>
                <SortTh {...by("ends")} className="py-2 pe-4 font-medium">
                  {t("ends")}
                </SortTh>
                <th className="py-2">
                  <span className="sr-only">{t("end")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="py-2 pe-4">
                    <span className="flex flex-wrap items-center gap-2">
                      {device(s)}
                      {s.current ? <Badge tone="info">{t("current")}</Badge> : null}
                    </span>
                  </td>
                  <td className="py-2 pe-4 text-text-muted numeric">{s.ipAddress ?? "—"}</td>
                  <td className="py-2 pe-4">
                    <DateText value={s.signedInAt} format="datetime" />
                  </td>
                  <td className="py-2 pe-4">
                    <DateText value={s.lastSeenAt} format="relative" />
                  </td>
                  <td className="py-2 pe-4">
                    <DateText value={s.endsAt} format="datetime" />
                  </td>
                  <td className="py-2 text-end">
                    {s.current || !canEnd ? null : (
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<LogOut />}
                        aria-label={t("endDevice", { device: device(s) })}
                        onClick={() => setEnding(s)}
                      >
                        {t("end")}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={ending !== null}
        onOpenChange={(open) => !open && setEnding(null)}
        title={t("endTitle")}
        description={ending ? t("endBody", { device: device(ending) }) : ""}
        confirmLabel={t("end")}
        tone="danger"
        onConfirm={() => (ending ? end(ending) : Promise.resolve())}
      />
    </Card>
  );
}
