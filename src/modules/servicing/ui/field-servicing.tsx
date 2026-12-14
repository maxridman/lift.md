"use client";

import { Camera, ClipboardPen, Package, PauseCircle, PlayCircle, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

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
  latestReturnDay,
  recordIdlePeriodSchema,
  recordSparePartSchema,
} from "../schemas";
import type { OpenIdle } from "../service/queues";

/** A phone visit says something: a comment, or the photo or video it carries. */
const fieldVisitSchema = addServiceLogEntrySchema.refine(
  (v) => Boolean(v.body?.trim()) || v.fileIds.length > 0,
  { path: ["body"], message: "required" },
);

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
  // A photo or video taken from the page's own buttons, handed to the visit form.
  const [recorded, setRecorded] = useState<readonly File[]>([]);
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const close = (open: boolean) => {
    if (open) return;
    setDrawer(null);
    setRecorded([]);
  };
  const openVisitWith = (files: readonly File[]) => {
    setRecorded(files);
    setDrawer("visit");
  };
  if (!can.log && !can.idle && !can.parts) {
    return <Alert tone="info">{t("field.readOnly")}</Alert>;
  }
  const today = todayInChisinau(new Date());

  // Max 2026-12-14: a visit is only a comment; the photo or video taken from
  // the page's buttons is listed under it, with no picker of its own.
  const visitFields: FieldSpec[] = [
    { name: "body", label: t("field.comment"), kind: "textarea", required: recorded.length === 0 },
    ...(recorded.length > 0
      ? [
          {
            name: "fileIds",
            label: t("field.attached"),
            kind: "files",
            upload: {
              purpose: "servicing.media",
              accept: MEDIA_ACCEPT,
              picker: false,
              maxFiles: 20,
              initialFiles: recorded,
            },
          } satisfies FieldSpec,
        ]
      : []),
  ];
  // Max 2026-12-14: a technician never picks a day still to come.
  const stoppedFields: FieldSpec[] = [
    { name: "from", label: t("idle.from"), kind: "date", required: true, maxDate: today },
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
    {
      name: "installedOn",
      label: t("part.installedOn"),
      kind: "date",
      required: true,
      maxDate: today,
    },
    // No price on the phone (Max 2026-12-14): the office prices the request.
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
      {can.log ? (
        // Max 2026-12-14: photo and video side by side, each opening the
        // camera at once; the shot opens the visit form with it uploading.
        <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("field.record")}>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            aria-hidden
            tabIndex={-1}
            data-testid="field-photo-input"
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              if (files.length > 0) openVisitWith(files);
            }}
          />
          <Button
            size="lg"
            variant="secondary"
            iconLeft={<Camera />}
            onClick={() => photoInput.current?.click()}
          >
            {t("field.photo")}
          </Button>
          <input
            ref={videoInput}
            type="file"
            accept="video/mp4,video/quicktime"
            capture="environment"
            hidden
            aria-hidden
            tabIndex={-1}
            data-testid="field-video-input"
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              if (files.length > 0) openVisitWith(files);
            }}
          />
          <Button
            size="lg"
            variant="secondary"
            iconLeft={<Video />}
            onClick={() => videoInput.current?.click()}
          >
            {t("field.video")}
          </Button>
        </div>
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
          schema={fieldVisitSchema}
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
          defaults={{
            idlePeriodId: openIdle.id,
            returnedOn: latestReturnDay(openIdle.from, today),
          }}
          fields={[
            {
              name: "returnedOn",
              label: t("idle.returnedOn"),
              kind: "date",
              required: true,
              maxDate: latestReturnDay(openIdle.from, today),
            },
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
