"use client";
/* Required for destructive and money-changing actions (docs/UI-COMPONENTS.md). */
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button } from "../primitives/button";
import { Dialog } from "../primitives/dialog";
import { Field } from "../primitives/field";
import { Textarea } from "../primitives/input";

export const MIN_REASON_LENGTH = 5;

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: ReactNode;
  tone?: "primary" | "danger";
  requireReason?: boolean;
  /** Shows the reason field as optional (ignored when requireReason is set). */
  askReason?: boolean;
  /** Names the confirm button for on-screen guides (ADR-105). */
  guideId?: string;
  /** Resolve to close; reject or throw to keep it open (the caller shows the error). */
  onConfirm: (reason: string | undefined) => Promise<void> | void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = "primary",
  requireReason = false,
  askReason = false,
  guideId,
  onConfirm,
}: ConfirmDialogProps) {
  const t = useTranslations("ui");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const reasonOk = !requireReason || reason.trim().length >= MIN_REASON_LENGTH;

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) {
      setReason("");
      setTouched(false);
    }
    onOpenChange(next);
  };

  const confirm = async () => {
    setTouched(true);
    if (!reasonOk) return;
    setBusy(true);
    try {
      await onConfirm(requireReason || askReason ? reason.trim() || undefined : undefined);
      setReason("");
      setTouched(false);
      onOpenChange(false);
    } catch {
      // stays open; the caller reports the error
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={() => close(false)} disabled={busy}>
            {t("cancel")}
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            loading={busy}
            onClick={confirm}
            data-guide={guideId}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {requireReason || askReason ? (
        <Field
          label={t("reason")}
          required={requireReason}
          optionalLabel={t("optional")}
          hint={
            requireReason ? t("reasonHint", { min: MIN_REASON_LENGTH }) : t("reasonOptionalHint")
          }
          error={touched && !reasonOk ? t("reasonTooShort", { min: MIN_REASON_LENGTH }) : undefined}
        >
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
    </Dialog>
  );
}
