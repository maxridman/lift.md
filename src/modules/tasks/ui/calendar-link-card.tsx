"use client";

import { CalendarSync, Copy, RefreshCw, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Alert, Button, Card, ConfirmDialog, DateText, useActionRunner, useToast } from "@/ui";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface CalendarLinkView {
  active: boolean;
  createdAt: string | null;
  lastReadAt: string | null;
}

/**
 * "Calendar link" on the profile (ADR-099, Max 2026-12-29 "Private link,
 * one way"): an address that Google Calendar, Outlook or a phone subscribes
 * to. The address is shown once, right after it is made; a new one stops
 * the old one.
 */
export function CalendarLinkCard({
  link,
  appUrl,
  create,
  stop,
}: {
  link: CalendarLinkView;
  /** The CRM's public address, so the copied link works outside the browser. */
  appUrl: string;
  create: (values: unknown) => Promise<ActionResult<{ token: string }>>;
  stop: Action;
}) {
  const t = useTranslations("tasks.calendarLink");
  const run = useActionRunner();
  const router = useRouter();
  const toast = useToast();
  const [address, setAddress] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"replace" | "stop" | null>(null);
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setBusy(true);
    const made = await run(() => create({}), t("created")).catch(() => null);
    setBusy(false);
    if (made) setAddress(`${appUrl.replace(/\/$/, "")}/api/v1/calendar/${made.token}.ics`);
  };
  // `navigator.clipboard` is missing outside a secure context: then the address is in the toast.
  const copy = (text: string) =>
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(() => toast.add({ tone: "success", title: t("copied") }))
      .catch(() => toast.add({ tone: "danger", title: t("copyFailed"), description: text }));

  return (
    <Card title={t("title")} description={t("description")}>
      {address ? (
        <div className="flex flex-col gap-3">
          <Alert tone="warning" title={t("shownOnce")}>
            {t("shownOnceHelp")}
          </Alert>
          <p className="font-mono text-label break-all select-all" aria-label={t("address")}>
            {address}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" iconLeft={<Copy />} onClick={() => copy(address)}>
              {t("copy")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setAddress(null);
                router.refresh();
              }}
            >
              {t("done")}
            </Button>
          </div>
          <p className="text-secondary text-text-muted">{t("howTo")}</p>
        </div>
      ) : link.active ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body">
            {t("active")}{" "}
            <span className="text-text-muted">
              ({t("made")} <DateText value={link.createdAt!} />
              {link.lastReadAt ? (
                <>
                  , {t("lastRead")} <DateText value={link.lastReadAt} />
                </>
              ) : null}
              )
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              iconLeft={<RefreshCw />}
              disabled={busy}
              onClick={() => setConfirm("replace")}
            >
              {t("replace")}
            </Button>
            <Button
              variant="ghost"
              iconLeft={<Unlink />}
              disabled={busy}
              onClick={() => setConfirm("stop")}
            >
              {t("stop")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body text-text-muted">{t("none")}</p>
          <Button
            data-guide="tasks.calendarLink"
            variant="primary"
            iconLeft={<CalendarSync />}
            disabled={busy}
            onClick={make}
          >
            {t("create")}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === "stop" ? t("stopTitle") : t("replaceTitle")}
        description={confirm === "stop" ? t("stopHelp") : t("replaceHelp")}
        confirmLabel={confirm === "stop" ? t("stop") : t("replace")}
        tone={confirm === "stop" ? "danger" : "primary"}
        onConfirm={async () => {
          if (confirm === "stop") await run(() => stop({}), t("stopped"));
          else await make();
          setConfirm(null);
        }}
      />
    </Card>
  );
}
