"use client";

import { BatteryCharging } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { todayInChisinau } from "@/platform/dates";
import { Alert, Button, DateText, SchemaFormDrawer } from "@/ui";

import { recordUpsDischargeSchema } from "../schemas";

/** Records a full UPS discharge (ADR-118), today or on a past day. */
export function UpsDischargeButton({
  elevatorId,
  action,
}: {
  elevatorId: string;
  action: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("servicing.ups");
  const [open, setOpen] = useState(false);
  const today = todayInChisinau(new Date());
  return (
    <>
      <Button variant="secondary" iconLeft={<BatteryCharging />} onClick={() => setOpen(true)}>
        {t("record")}
      </Button>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="ups-discharge"
          title={t("record")}
          intro={t("intro")}
          schema={recordUpsDischargeSchema}
          defaults={{ elevatorId, doneOn: today, note: "" }}
          fields={[
            {
              name: "doneOn",
              label: t("doneOn"),
              kind: "date",
              required: true,
              maxDate: today,
            },
            { name: "note", label: t("note"), kind: "textarea" },
          ]}
          action={action}
          success={t("saved")}
          idempotent
        />
      ) : null}
    </>
  );
}

/** At the top of the lift's page while its UPS waits for the half-yearly full discharge. */
export function UpsDueAlert({ dueOn }: { dueOn: string }) {
  const t = useTranslations("servicing.ups");
  return (
    <Alert tone="warning" title={t("dueTitle")}>
      {t("dueSince")} <DateText value={dueOn} />. {t("dueBody")}
    </Alert>
  );
}
