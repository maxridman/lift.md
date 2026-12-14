"use client";

import { FileDown, Printer, QrCode } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, buttonVariants, usePermissions, useToast, useActionRunner } from "@/ui";

import { issueQrTagsAction } from "../actions";
import { SendToPrinterButton } from "./send-to-printer";

/** Elevators page: issue missing stickers and print the unprinted ones (register.qr.manage). */
export function QrSheetActions() {
  const t = useTranslations("register.qr");
  const permissions = usePermissions();
  const run = useActionRunner();
  const toast = useToast();
  const tp = useTranslations("problems");
  const [busy, setBusy] = useState(false);
  if (!permissions.has("register.qr.manage")) return null;

  const issue = async () => {
    setBusy(true);
    try {
      // The toast text needs the count, so the success toast is the count message.
      const outcome = await issueQrTagsAction();
      await run(
        async () => outcome,
        t("bulkIssued", { count: outcome.ok ? outcome.data.issued : 0 }),
      );
    } catch (error) {
      // A refused action was already shown by run(); a crash or lost connection was not.
      if (!(error instanceof Error && /^[a-z_]+$/.test(error.message)))
        toast.add({ tone: "danger", title: tp("internal") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" iconLeft={<QrCode />} loading={busy} onClick={() => void issue()}>
        {t("bulkIssue")}
      </Button>
      <PrintLabelsButton fields={{ unprinted: "true" }} label={t("printUnprinted")} />
      <PrintLabelsButton fields={{ unprinted: "true" }} label={t("downloadZpl")} format="zpl" />
      <SendToPrinterButton filter={{ unprinted: true }} />
    </div>
  );
}

/**
 * Downloads stickers by form post (printing marks tags printed, so it is not
 * a link); the browser saves the file and stays on the page. `pdf` is the A4
 * sheet, `zpl` the 70 x 32 mm roll labels for a Zebra printer (ADR-072).
 */
export function PrintLabelsButton({
  fields,
  label,
  size,
  format = "pdf",
}: {
  fields: Record<string, string>;
  label: string;
  size?: "sm";
  format?: "pdf" | "zpl";
}) {
  const Glyph = format === "zpl" ? FileDown : Printer;
  return (
    <form method="post" action={`/api/v1/qr-labels.${format}`}>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button type="submit" className={buttonVariants({ variant: "secondary", size })}>
        <Glyph aria-hidden="true" />
        {label}
      </button>
    </form>
  );
}
