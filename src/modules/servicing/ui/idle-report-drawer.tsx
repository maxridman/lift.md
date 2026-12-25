"use client";

import { useTranslations } from "next-intl";
import { z } from "zod";

import { type FieldSpec, SchemaFormDrawer, sortByLabel } from "@/ui";

import { IDLE_REASONS, recordIdlePeriodSchema } from "../schemas";
import type { Action } from "./queue-screens";

/** The search needs a pick: its message belongs under the search, not under the id it sets. */
const pickedSchema = recordIdlePeriodSchema.and(z.object({ elevator: z.looseObject({}) }));

/**
 * The office's idle report: the elevator is known (Elevator Board), or picked
 * with a search (`search`, from a mail conversation). Mounted only while open.
 */
export function IdleReportDrawer({
  onClose,
  formId,
  title,
  elevatorId = null,
  search,
  today,
  withUntil = false,
  note = "",
  action,
}: {
  onClose: () => void;
  formId: string;
  title: string;
  elevatorId?: string | null;
  search?: {
    label: string;
    placeholder: string;
    load: NonNullable<FieldSpec["lookup"]>["load"];
  };
  today: string;
  /** Offer the return day, for a stop that is already over. */
  withUntil?: boolean;
  /** The text the note starts with. */
  note?: string;
  action: Action;
}) {
  const t = useTranslations("servicing");
  return (
    <SchemaFormDrawer
      open
      onOpenChange={(open) => !open && onClose()}
      formId={formId}
      title={title}
      intro={t("board.outIntro")}
      schema={search ? pickedSchema : recordIdlePeriodSchema}
      defaults={{ elevatorId, from: today, until: null, reason: "breakdown", note }}
      fields={[
        ...(search
          ? [
              {
                name: "elevator",
                label: search.label,
                kind: "lookup" as const,
                required: true,
                lookup: {
                  load: search.load,
                  placeholder: search.placeholder,
                  clear: { elevatorId: null },
                },
              },
            ]
          : []),
        { name: "from", label: t("idle.from"), kind: "date", required: true },
        ...(withUntil ? [{ name: "until", label: t("board.until"), kind: "date" as const }] : []),
        {
          name: "reason",
          label: t("idle.reason"),
          kind: "select",
          required: true,
          options: sortByLabel(
            IDLE_REASONS.map((r) => ({ value: r, label: t(`idleReasons.${r}`) })),
          ),
        },
        { name: "note", label: t("idle.note"), kind: "textarea" },
      ]}
      action={action}
      success={t("idle.saved")}
      idempotent
    />
  );
}
