"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  Button,
  DateRangePicker,
  Dialog,
  Field,
  isValidRange,
  Select,
  Textarea,
  useToast,
  type DateRange,
} from "@/ui";
import type { IsoDate } from "@/platform/dates";
import { PREVIEW_TODAY } from "../fixtures";
import { previewMarker } from "../marker";

export { previewMarker };

const REASONS = ["repair", "parts", "power", "client", "inspection"] as const;

/** Report an idle period: half-open [from, to), "back in service on" as the exclusive end. */
export function ReportIdleDialog({
  open,
  onOpenChange,
  elevatorCode,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  elevatorCode: string;
}) {
  const t = useTranslations("preview.idle");
  const tu = useTranslations("ui");
  const te = useTranslations("errors");
  const toast = useToast();
  const [range, setRange] = useState<DateRange>({ from: PREVIEW_TODAY as IsoDate, to: null });
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const rangeOk = isValidRange(range, true);

  const submit = () => {
    setSubmitted(true);
    if (!rangeOk || !reason) return;
    toast.add({
      tone: "success",
      title: t("reported", { code: elevatorCode }),
      description: t("reportedHint"),
    });
    onOpenChange(false);
    setSubmitted(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("reportTitle", { code: elevatorCode })}
      description={t("reportDescription")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {tu("cancel")}
          </Button>
          <Button onClick={submit}>{t("submit")}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-field">
        <DateRangePicker
          value={range}
          onChange={setRange}
          fromLabel={t("from")}
          toLabel={t("backInService")}
          allowOpenEnd
          error={submitted && !rangeOk ? te("dateOrder") : undefined}
        />
        <Field
          label={t("reason")}
          required
          error={submitted && !reason ? te("required") : undefined}
        >
          {(p) => (
            <Select
              {...p}
              placeholder={t("reasonPlaceholder")}
              value={reason}
              onChange={setReason}
              options={REASONS.map((r) => ({ value: r, label: t(`reasons.${r}`) }))}
            />
          )}
        </Field>
        <Field label={t("note")} optionalLabel={tu("optional")}>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
