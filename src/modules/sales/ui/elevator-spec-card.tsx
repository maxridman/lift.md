"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  FileList,
  SchemaFormDrawer,
  StatusBadge,
  type StoredFileItem,
  useActionRunner,
} from "@/ui";

import { ELEVATOR_KINDS, MACHINE_ROOMS } from "../engine/lead";
import { addElevatorSpecSchema, updateElevatorSpecSchema } from "../schemas";

/*
 * The client's elevator specification on an opportunity (CRM revision 2,
 * ADR-079): one block per kind of elevator the client wants. Vendor requests
 * made before revision 2 are listed read only under it.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface ElevatorSpecView {
  id: string;
  version: number;
  quantity: number;
  kind: string;
  loadKg: number | null;
  /** m/s, as text ("1.00"). */
  speed: string | null;
  stops: number | null;
  travelHeightMm: number | null;
  shaftWidthMm: number | null;
  shaftDepthMm: number | null;
  pitDepthMm: number | null;
  headroomMm: number | null;
  machineRoom: string | null;
  doorType: string | null;
  doorWidthMm: number | null;
  cabinFinish: string | null;
  notes: string | null;
}

/** A vendor request from before revision 2 (history only). */
export interface VendorRequestView {
  id: string;
  vendorName: string;
  requirements: string;
  status: "requested" | "received" | "cancelled";
  requestedAt: string;
  requestedBy: string | null;
  files: StoredFileItem[];
}

export interface ElevatorSpecActions {
  add: Action;
  update: Action;
  remove: Action;
}

type Dialog = null | "add" | { edit: ElevatorSpecView } | { remove: ElevatorSpecView };

/** "1.60" -> "1.6": the stored scale is not what people typed. */
const speedText = (v: string | null) => (v === null ? null : String(Number(v)));

function useSpecLabels() {
  const t = useTranslations("sales.elevatorSpec");
  const kind = (k: string) =>
    (ELEVATOR_KINDS as readonly string[]).includes(k) ? t(`kinds.${k as "other"}`) : k;
  const heading = (s: Pick<ElevatorSpecView, "quantity" | "kind">) =>
    t("heading", { quantity: s.quantity, kind: kind(s.kind) });
  const items = (s: ElevatorSpecView) => {
    const mm = (v: number | null) => (v === null ? null : t("mm", { value: v }));
    const rows: { label: string; value: string | null }[] = [
      { label: t("loadKg"), value: s.loadKg === null ? null : t("kg", { value: s.loadKg }) },
      {
        label: t("speed"),
        value: s.speed === null ? null : t("ms", { value: speedText(s.speed)! }),
      },
      { label: t("stops"), value: s.stops === null ? null : String(s.stops) },
      { label: t("travelHeight"), value: mm(s.travelHeightMm) },
      {
        label: t("shaft"),
        value:
          s.shaftWidthMm === null && s.shaftDepthMm === null
            ? null
            : t("shaftSize", { width: s.shaftWidthMm ?? "?", depth: s.shaftDepthMm ?? "?" }),
      },
      { label: t("pitDepth"), value: mm(s.pitDepthMm) },
      { label: t("headroom"), value: mm(s.headroomMm) },
      {
        label: t("machineRoom"),
        value: s.machineRoom === null ? null : t(`machineRooms.${s.machineRoom as "with"}`),
      },
      {
        label: t("door"),
        value:
          s.doorType === null && s.doorWidthMm === null
            ? null
            : [s.doorType, mm(s.doorWidthMm)].filter(Boolean).join(", "),
      },
      { label: t("cabinFinish"), value: s.cabinFinish },
    ];
    return [
      ...rows.filter((r) => r.value !== null),
      ...(s.notes ? [{ label: t("notes"), value: s.notes, wide: true }] : []),
    ];
  };
  return { heading, items };
}

/** Read only: the blocks, for beside the offer lines. */
export function ElevatorSpecSummary({ specs }: { specs: ElevatorSpecView[] }) {
  const t = useTranslations("sales.elevatorSpec");
  const { heading, items } = useSpecLabels();
  return (
    <Card title={t("title")}>
      {specs.length === 0 ? (
        <p className="text-secondary text-text-muted">{t("none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border" aria-label={t("title")}>
          {specs.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <span className="text-body font-medium">{heading(s)}</span>
              <DescriptionList columns={3} items={items(s)} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ElevatorSpecCard({
  opportunityId,
  specs,
  vendorRequests,
  writable,
  actions,
}: {
  opportunityId: string;
  specs: ElevatorSpecView[];
  vendorRequests: VendorRequestView[];
  writable: boolean;
  actions: ElevatorSpecActions;
}) {
  const t = useTranslations("sales.elevatorSpec");
  const run = useActionRunner();
  const { heading, items } = useSpecLabels();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const editing = dialog && typeof dialog === "object" && "edit" in dialog ? dialog.edit : null;
  const removing =
    dialog && typeof dialog === "object" && "remove" in dialog ? dialog.remove : null;

  const fields = [
    { name: "quantity", label: t("quantity"), kind: "int" as const, required: true },
    {
      name: "kind",
      label: t("kind"),
      kind: "select" as const,
      required: true,
      options: ELEVATOR_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })),
    },
    { name: "loadKg", label: t("loadKgField"), kind: "int" as const },
    { name: "speed", label: t("speedField"), hint: t("speedHint") },
    { name: "stops", label: t("stops"), kind: "int" as const },
    { name: "travelHeightMm", label: t("travelHeightField"), kind: "int" as const },
    { name: "shaftWidthMm", label: t("shaftWidthField"), kind: "int" as const },
    { name: "shaftDepthMm", label: t("shaftDepthField"), kind: "int" as const },
    { name: "pitDepthMm", label: t("pitDepthField"), kind: "int" as const },
    { name: "headroomMm", label: t("headroomField"), kind: "int" as const },
    {
      name: "machineRoom",
      label: t("machineRoom"),
      kind: "select" as const,
      options: [
        { value: "", label: "—" },
        ...MACHINE_ROOMS.map((m) => ({ value: m, label: t(`machineRooms.${m}`) })),
      ],
    },
    { name: "doorType", label: t("doorType"), hint: t("doorTypeHint") },
    { name: "doorWidthMm", label: t("doorWidthField"), kind: "int" as const },
    { name: "cabinFinish", label: t("cabinFinish") },
    { name: "notes", label: t("notes"), kind: "textarea" as const },
  ];
  const values = (s: ElevatorSpecView | null) => ({
    quantity: s?.quantity ?? 1,
    kind: s?.kind ?? "passenger",
    loadKg: s?.loadKg ?? null,
    speed: speedText(s?.speed ?? null) ?? "",
    stops: s?.stops ?? null,
    travelHeightMm: s?.travelHeightMm ?? null,
    shaftWidthMm: s?.shaftWidthMm ?? null,
    shaftDepthMm: s?.shaftDepthMm ?? null,
    pitDepthMm: s?.pitDepthMm ?? null,
    headroomMm: s?.headroomMm ?? null,
    machineRoom: s?.machineRoom ?? "",
    doorType: s?.doorType ?? "",
    doorWidthMm: s?.doorWidthMm ?? null,
    cabinFinish: s?.cabinFinish ?? "",
    notes: s?.notes ?? "",
  });

  return (
    <Card
      title={t("title")}
      description={t("intro")}
      actions={
        writable ? (
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<Plus />}
            onClick={() => setDialog("add")}
          >
            {t("add")}
          </Button>
        ) : null
      }
    >
      {specs.length === 0 ? (
        <p className="text-secondary text-text-muted">{t("none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border" aria-label={t("title")}>
          {specs.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body font-medium">{heading(s)}</span>
                {writable ? (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      iconLeft={<Pencil />}
                      aria-label={t("editFor", { heading: heading(s) })}
                      onClick={() => setDialog({ edit: s })}
                    >
                      {t("edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      iconLeft={<Trash2 />}
                      aria-label={t("removeFor", { heading: heading(s) })}
                      onClick={() => setDialog({ remove: s })}
                    >
                      {t("remove")}
                    </Button>
                  </div>
                ) : null}
              </div>
              <DescriptionList columns={3} items={items(s)} />
            </li>
          ))}
        </ul>
      )}
      {vendorRequests.length ? (
        <div className="mt-6 flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-body font-medium">{t("earlierRequests")}</h3>
          <ul className="flex flex-col gap-3" aria-label={t("earlierRequests")}>
            {vendorRequests.map((r) => (
              <li key={r.id} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-secondary font-medium">{r.vendorName}</span>
                  <StatusBadge domain="specRequest" status={r.status} />
                </div>
                <p className="text-secondary whitespace-pre-line">{r.requirements}</p>
                <p className="text-secondary text-text-muted">
                  <DateText value={r.requestedAt} />
                  {r.requestedBy ? ` · ${r.requestedBy}` : ""}
                </p>
                {r.files.length ? <FileList files={r.files} /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {dialog === "add" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="elevator-spec-add"
          title={t("add")}
          intro={t("formIntro")}
          schema={addElevatorSpecSchema}
          defaults={{ opportunityId, ...values(null) }}
          fields={fields}
          action={actions.add}
          success={t("added")}
        />
      ) : null}
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="elevator-spec-edit"
          title={t("edit")}
          schema={updateElevatorSpecSchema}
          defaults={{ id: editing.id, version: editing.version, ...values(editing) }}
          fields={fields}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(v) => !v && close()}
        title={t("remove")}
        description={removing ? t("removeDescription", { heading: heading(removing) }) : ""}
        confirmLabel={t("remove")}
        tone="danger"
        onConfirm={async () => {
          if (!removing) return;
          await run(() => actions.remove({ id: removing.id }), t("removed"));
          close();
        }}
      />
    </Card>
  );
}
