"use client";

import { useTranslations } from "next-intl";
import { z } from "zod";

import { SchemaFormDrawer } from "@/ui";

import type { MailAction } from "./use-mail-action";

const password = z.string().trim().min(1).max(200);
const personalForm = z.object({ password });
/** The form's own shape; the service validates again. */
const sharedForm = z.object({
  address: z.email().max(254),
  displayName: z.string().trim().max(120).optional(),
  password,
});

/** What is being connected: one's own mailbox, a new shared one, or a known shared one again. */
export type ZohoTarget =
  { kind: "personal" } | { kind: "shared"; address?: string; displayName?: string | null };

/**
 * Connects a Zoho mailbox (ADR-112): where to make an app password there, and
 * the field it is pasted into. The password goes to the server once and is
 * never shown again.
 */
export function ZohoConnectDrawer({
  target,
  connect,
  onClose,
}: {
  target: ZohoTarget;
  connect: MailAction;
  onClose: () => void;
}) {
  const t = useTranslations("mail.zoho");
  const known = target.kind === "shared" ? target.address : undefined;
  const asksAddress = target.kind === "shared" && known === undefined;
  return (
    <SchemaFormDrawer
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      formId="mail-connect-zoho"
      title={t("title")}
      description={known}
      intro={
        <ol className="flex list-decimal flex-col gap-1 ps-4">
          <li>{t("stepImap")}</li>
          <li>{t("stepPassword")}</li>
          <li>{t("stepPaste")}</li>
        </ol>
      }
      submitLabel={t("connect")}
      schema={asksAddress ? sharedForm : personalForm}
      defaults={asksAddress ? { address: "", displayName: "", password: "" } : { password: "" }}
      fields={[
        ...(asksAddress
          ? [
              { name: "address", label: t("address"), required: true, hint: t("addressHint") },
              { name: "displayName", label: t("name") },
            ]
          : []),
        {
          name: "password",
          label: t("password"),
          kind: "password" as const,
          required: true,
          hint: t("passwordHint"),
        },
      ]}
      action={(values) => {
        if (target.kind === "personal") {
          return connect({ kind: "personal", ...personalForm.parse(values) });
        }
        const v = known
          ? { address: known, displayName: target.displayName, ...personalForm.parse(values) }
          : sharedForm.parse(values);
        return connect({ kind: "shared", ...v, displayName: v.displayName || undefined });
      }}
      success={t("checking")}
    />
  );
}
