"use client";

import { QrCode, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  type LabelDrawing,
  LabelPicture,
  useActionRunner,
} from "@/ui";

import { rotateQrTagAction } from "../actions";
import type { ElevatorQr } from "../service/qr";
import { PrintLabelsButton } from "./qr-sheet-actions";
import { SendToPrinterButton } from "./send-to-printer";

/**
 * The elevator's QR sticker (docs/ARCHITECTURE.md section 6): when it was
 * issued and printed; managers (`register.qr.manage`) see the encoded URL,
 * print the label and replace a damaged or copied sticker.
 */
export function ElevatorQrCard({
  elevatorId,
  qr,
  label,
  canManage,
  active,
}: {
  elevatorId: string;
  qr: ElevatorQr;
  /** The sticker as printed (CRM revision 1, remark 4); null when not shown. */
  label?: LabelDrawing | null;
  canManage: boolean;
  active: boolean;
}) {
  const t = useTranslations("register.qr");
  const run = useActionRunner();
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);

  const issue = async () => {
    setBusy(true);
    try {
      await run(() => rotateQrTagAction({ elevatorId, tagId: null, reason: "issue" }), t("issued"));
    } catch {
      // The problem was already shown.
    } finally {
      setBusy(false);
    }
  };

  const actions =
    canManage && active ? (
      qr ? (
        <div className="flex flex-wrap gap-2">
          <PrintLabelsButton fields={{ elevatorId }} size="sm" label={t("print")} />
          <PrintLabelsButton
            fields={{ elevatorId }}
            size="sm"
            label={t("downloadZpl")}
            format="zpl"
          />
          <SendToPrinterButton filter={{ elevatorIds: [elevatorId] }} size="sm" />
          <Button
            variant="secondary"
            size="sm"
            iconLeft={<RefreshCw />}
            onClick={() => setReplacing(true)}
          >
            {t("replace")}
          </Button>
        </div>
      ) : (
        <Button size="sm" iconLeft={<QrCode />} loading={busy} onClick={() => void issue()}>
          {t("issue")}
        </Button>
      )
    ) : null;

  return (
    <Card data-guide="elevators.qr" title={t("title")}>
      {qr && label ? (
        <div className="mb-4">
          <LabelPicture label={label} title={t("labelPicture")} />
        </div>
      ) : null}
      {qr ? (
        <DescriptionList
          items={[
            { label: t("issuedAt"), value: <DateText value={qr.issuedAt} /> },
            {
              label: t("printedAt"),
              value: qr.printedAt ? <DateText value={qr.printedAt} /> : t("notPrinted"),
            },
            ...(qr.url
              ? [{ label: t("url"), value: <span className="font-mono break-all">{qr.url}</span> }]
              : []),
          ]}
        />
      ) : (
        <p className="text-body text-text-muted">{t("none")}</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2 empty:hidden">{actions}</div>
      {qr ? (
        <ConfirmDialog
          open={replacing}
          onOpenChange={setReplacing}
          title={t("replaceTitle")}
          description={t("replaceBody")}
          confirmLabel={t("replaceConfirm")}
          tone="danger"
          requireReason
          onConfirm={async (reason) => {
            await run(
              () => rotateQrTagAction({ elevatorId, tagId: qr.tagId, reason: reason ?? "" }),
              t("replaced"),
            );
          }}
        />
      ) : null}
    </Card>
  );
}
