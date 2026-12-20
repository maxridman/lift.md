"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { Button, Dialog, useActionRunner } from "@/ui";

import { useVersionTitle } from "./news-list";
import { ReleaseChanges } from "./release-screen";
import type { ReleaseView } from "./views";

/**
 * "What's new" (ADR-100 part B): after an update the first page shows the
 * version's changes once; "Got it" marks it read, closing it keeps it for
 * the next page.
 */
export function WhatsNewDialog({
  release,
  markRead,
}: {
  release: ReleaseView;
  markRead: (values: unknown) => Promise<ActionResult<{ marked: number }>>;
}) {
  const t = useTranslations("news");
  const version = useVersionTitle();
  const run = useActionRunner();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const gotIt = () => {
    setBusy(true);
    void run(() => markRead({ keys: [release.key] }), t("thanks"))
      .then(() => setOpen(false))
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      size="lg"
      title={t("whatsNewTitle")}
      description={version(release.name)}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Link
            href={`/news/version/${release.name}`}
            className="text-label font-medium text-primary hover:underline"
            onClick={() => setOpen(false)}
          >
            {t("openVersion")}
          </Link>
          <Button onClick={gotIt} disabled={busy}>
            {t("gotIt")}
          </Button>
        </div>
      }
    >
      <ReleaseChanges release={release} />
    </Dialog>
  );
}
