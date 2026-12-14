"use client";

import { ClipboardPen, Package, PauseCircle, PlayCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { todayInChisinau } from "@/platform/dates";
import {
  Alert,
  Button,
  DateText,
  type FieldSpec,
  SchemaFormDrawer,
  sortByLabel,
  StatusBadge,
} from "@/ui";

import {
  addServiceLogEntrySchema,
  endIdlePeriodSchema,
  IDLE_REASONS,
  LOG_KINDS,
  recordIdlePeriodSchema,
  recordSparePartSchema,
} from "../schemas";
import type { OpenIdle } from "../service/queues";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface FieldServicingActions {
  addVisit: Action;
  reportStopped: Action;
  backInService: Action;
  requestPart: Action;
}

type Drawer = "visit" | "stopped" | "back" | "part" | null;

/** Photos, videos and PDFs, as the servicing upload purpose allows (SERVICING_MEDIA). */
const MEDIA_ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,application/pdf,video/mp4,video/quicktime,audio/mp4,audio/x-m4a,audio/webm";

/**
 * The phone page's work buttons and their forms (M2 phase 4): log a visit
 * with photos, report the elevator stopped or back in service, request a
 * part. Each button shows only with its permission; the services check
 * again. The open stop decides between "stopped" and "back in service".
 */
export function FieldServicingButtons({
  elevatorId,
  openIdle,
  can,
  actions,
}: {
  elevatorId: string;
  openIdle: OpenIdle | null;
  can: { log: boolean; idle: boolean; parts: boolean };
  actions: FieldServicingActions;
}) {
  const t = useTranslations("servicing");
  const [drawer, setDrawer] = useState<Drawer>(null);
  const close = (open: boolean) => !open && setDrawer(null);
  if (!can.log && !can.idle && !can.parts) {
    return <Alert tone="info">{t("field.readOnly")}</Alert>;
  }
  const today = todayInChisinau(new Date());

  const visitFields: FieldSpec[] = [
    {
      name: "kind",
      label: t("visit.kind"),
      kind: "select",
      required: true,
      options: sortByLabel(LOG_KINDS.map((k) => ({ value: k, label: t(`logKinds.${k}`) }))),
    },
    { name: "body", label: t("visit.body"), kind: "textarea" },
    {
      name: "fileIds",
      label: t("visit.files"),
      hint: t("visit.filesHint"),
      kind: "files",
      upload: {
        purpose: "servicing.media",
        accept: MEDIA_ACCEPT,
        camera: true,
        voice: true,
        maxFiles: 20,
      },
    },
  ];
  const stoppedFields: FieldSpec[] = [
    { name: "from", label: t("idle.from"), kind: "date", required: true },
    {
      name: "reason",
      label: t("idle.reason"),
      kind: "select",
      required: true,
      options: sortByLabel(IDLE_REASONS.map((r) => ({ value: r, label: t(`idleReasons.${r}`) }))),
    },
    { name: "affectsFee", label: t("idle.affectsFee"), kind: "checkbox" },
    { name: "note", label: t("idle.note"), kind: "textarea" },
  ];
  const partFields: FieldSpec[] = [
    { name: "partName", label: t("part.partName"), required: true },
    { name: "partCode", label: t("part.partCode") },
    { name: "quantity", label: t("part.quantity"), required: true },
    { name: "unit", label: t("part.unit"), required: true },
    { name: "installedOn", label: t("part.installedOn"), kind: "date", required: true },
    {
      name: "unitPriceBani",
      label: t("part.unitPrice"),
      hint: t("part.unitPriceHint"),
      kind: "money",
    },
    { name: "billable", label: t("part.billable"), kind: "checkbox" },
  ];

  return (
    <>
      {can.log ? (
        <Button
          size="lg"
          className="w-full"
          iconLeft={<ClipboardPen />}
          onClick={() => setDrawer("visit")}
        >
          {t("field.addVisit")}
        </Button>
      ) : null}
      {can.idle || can.parts ? (
        <div className="grid grid-cols-2 gap-2">
          {can.idle ? (
            openIdle ? (
              <Button
                size="lg"
                variant="secondary"
                iconLeft={<PlayCircle />}
                onClick={() => setDrawer("back")}
              >
                {t("field.backInService")}
              </Button>
            ) : (
              <Button
                size="lg"
                variant="secondary"
                iconLeft={<PauseCircle />}
                onClick={() => setDrawer("stopped")}
              >
                {t("field.stopped")}
              </Button>
            )
          ) : null}
          {can.parts ? (
            <Button
              size="lg"
              variant="secondary"
              iconLeft={<Package />}
              onClick={() => setDrawer("part")}
              className={can.idle ? undefined : "col-span-2"}
            >
              {t("field.requestPart")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {drawer === "visit" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="servicing-visit"
          title={t("visit.title")}
          schema={addServiceLogEntrySchema}
          defaults={{
            elevatorId,
            kind: "maintenance_visit",
            occurredAt: new Date().toISOString(),
            body: "",
            fileIds: [],
          }}
          fields={visitFields}
          action={actions.addVisit}
          success={t("visit.saved")}
          idempotent
        />
      ) : null}
      {drawer === "stopped" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="servicing-stopped"
          title={t("idle.title")}
          intro={t("idle.intro")}
          schema={recordIdlePeriodSchema}
          defaults={{ elevatorId, from: today, reason: "breakdown", affectsFee: true, note: "" }}
          fields={stoppedFields}
          action={actions.reportStopped}
          success={t("idle.saved")}
          idempotent
        />
      ) : null}
      {drawer === "back" && openIdle ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="servicing-back"
          title={t("idle.backTitle")}
          schema={endIdlePeriodSchema}
          defaults={{ idlePeriodId: openIdle.id, returnedOn: today }}
          fields={[
            { name: "returnedOn", label: t("idle.returnedOn"), kind: "date", required: true },
          ]}
          action={actions.backInService}
          success={t("idle.backSaved")}
          idempotent
        />
      ) : null}
      {drawer === "part" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="servicing-part"
          title={t("part.title")}
          schema={recordSparePartSchema}
          defaults={{
            elevatorId,
            installedOn: today,
            partName: "",
            partCode: "",
            quantity: "1",
            // Statements are printed in Romanian: "buc" (pieces) is the default unit.
            unit: "buc",
            unitPriceBani: null,
            billable: true,
          }}
          fields={partFields}
          action={actions.requestPart}
          success={t("part.saved")}
          idempotent
        />
      ) : null}
    </>
  );
}

/** The open stop, above the register data. */
export function OpenIdleNotice({ openIdle }: { openIdle: OpenIdle }) {
  const t = useTranslations("servicing");
  const reasonKey = `idleReasons.${openIdle.reason}`;
  return (
    <Alert
      tone="warning"
      title={
        <>
          {t("field.stoppedSince")} <DateText value={openIdle.from} />
        </>
      }
    >
      <span className="flex flex-wrap items-center gap-2">
        <span>{t.has(reasonKey) ? t(reasonKey as never) : openIdle.reason}</span>
        <StatusBadge domain="idlePeriod" status={openIdle.status} />
        {openIdle.status === "reported" ? (
          <span className="text-secondary">{t("field.awaitingConfirmation")}</span>
        ) : null}
        {!openIdle.affectsFee ? <span className="text-secondary">{t("history.noFee")}</span> : null}
      </span>
    </Alert>
  );
}
