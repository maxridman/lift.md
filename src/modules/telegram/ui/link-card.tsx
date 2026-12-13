"use client";

import { Link2, Send, Unlink } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  DateText,
  useActionRunner,
} from "@/ui";

import type { LinkCode, MyTelegramLink } from "../service/links";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * "Telegram" on the profile (M5, ADR-063): link the account the bot knows
 * you by. A code lasts 10 minutes and works once; the deep link opens the
 * bot with the code filled in.
 */
export function TelegramLinkCard({
  link,
  createCode,
  unlink,
}: {
  link: MyTelegramLink | null;
  createCode: (values: unknown) => Promise<ActionResult<LinkCode>>;
  unlink: Action;
}) {
  const t = useTranslations("telegram.link");
  const run = useActionRunner();
  const [code, setCode] = useState<LinkCode | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <Card title={t("title")} description={t("description")}>
      {link ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body">
            {t.rich("linkedAs", {
              name: link.tgName ?? "",
              username: link.tgUsername ? `@${link.tgUsername}` : "",
              b: (chunks) => <strong>{chunks}</strong>,
            })}{" "}
            <span className="text-text-muted">
              (<DateText value={link.linkedAt} />)
            </span>
          </p>
          <Button variant="secondary" iconLeft={<Unlink />} onClick={() => setConfirming(true)}>
            {t("unlink")}
          </Button>
        </div>
      ) : code ? (
        <div className="flex flex-col gap-3">
          <Alert tone="info" title={t("codeTitle")}>
            {t("codeHelp", { minutes: 10 })}
          </Alert>
          <p className="text-h3 font-mono numeric select-all" aria-label={t("code")}>
            /start {code.code}
          </p>
          <div className="flex flex-wrap gap-2">
            {code.deepLink ? (
              <a
                className={buttonVariants({ variant: "primary" })}
                href={code.deepLink}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Send aria-hidden="true" />
                {t("openBot")}
              </a>
            ) : null}
            <Button variant="ghost" onClick={() => setCode(null)}>
              {t("done")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body text-text-muted">{t("notLinked")}</p>
          <Button
            variant="primary"
            iconLeft={<Link2 />}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const made = await run(() => createCode({}), t("codeCreated")).catch(() => null);
              setBusy(false);
              if (made) setCode(made);
            }}
          >
            {t("link")}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("unlinkTitle")}
        description={t("unlinkDescription")}
        confirmLabel={t("unlink")}
        tone="danger"
        onConfirm={async () => {
          await run(() => unlink({}), t("unlinked"));
          setConfirming(false);
        }}
      />
    </Card>
  );
}
