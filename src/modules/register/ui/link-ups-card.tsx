"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Badge, Button, Card, DateText, DescriptionList, SchemaFormDrawer } from "@/ui";

import { setElevatorLinkUpsAction } from "../actions";
import { DISPATCHER_LINK_TYPES, LINK_UPS_STATES, setElevatorLinkUpsSchema } from "../schemas";
import type { ElevatorDetail } from "../service/queries";

const stateOf = (value: boolean | null) => (value === null ? "unknown" : value ? "yes" : "no");

/**
 * The lift's emergency link to the dispatcher and its UPS (Max, 2026-12-30,
 * ADR-118), on the desktop and phone lift pages. The discharge dates and the
 * button that records one come from servicing through the page.
 */
export function LinkUpsCard({
  elevator: e,
  canEdit,
  discharge = null,
  action,
}: {
  elevator: Pick<
    ElevatorDetail,
    "id" | "internalCode" | "archived" | "dispatcherLink" | "dispatcherLinkType" | "ups"
  >;
  /** `register.elevator.link_ups`. */
  canEdit: boolean;
  /** The UPS's last and next full discharge, for readers of servicing. */
  discharge?: { lastOn: string | null; dueOn: string; due: boolean } | null;
  /** Records a full discharge. */
  action?: ReactNode;
}) {
  const t = useTranslations("register.elevator.linkUps");
  const tf = useTranslations("register.form");
  const [editing, setEditing] = useState(false);
  const states = LINK_UPS_STATES.map((v) => ({ value: v, label: t(`states.${v}`) }));
  return (
    <Card
      title={t("title")}
      actions={
        canEdit && !e.archived ? (
          <Button
            variant="ghost"
            size="sm"
            iconLeft={<Pencil />}
            aria-label={t("edit")}
            onClick={() => setEditing(true)}
          >
            {tf("edit")}
          </Button>
        ) : undefined
      }
    >
      <DescriptionList
        items={[
          {
            label: t("dispatcherLink"),
            value: e.dispatcherLinkType
              ? t("linkWithType", { type: t(`types.${e.dispatcherLinkType}`) })
              : t(`states.${stateOf(e.dispatcherLink)}`),
          },
          { label: t("ups"), value: t(`states.${stateOf(e.ups)}`) },
          ...(discharge
            ? [
                {
                  label: t("lastDischarge"),
                  value: discharge.lastOn ? (
                    <DateText value={discharge.lastOn} />
                  ) : (
                    t("noDischarge")
                  ),
                },
                {
                  label: t("nextDischarge"),
                  value: (
                    <span className="flex flex-wrap items-center gap-2">
                      <DateText value={discharge.dueOn} />
                      {discharge.due ? <Badge tone="warning">{t("due")}</Badge> : null}
                    </span>
                  ),
                },
              ]
            : []),
        ]}
      />
      {action ? <div className="mt-4">{action}</div> : null}
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={setEditing}
          formId="elevator-link-ups"
          title={t("title")}
          description={e.internalCode}
          schema={setElevatorLinkUpsSchema}
          defaults={{
            elevatorId: e.id,
            dispatcherLink: stateOf(e.dispatcherLink),
            dispatcherLinkType: e.dispatcherLinkType ?? "unknown",
            ups: stateOf(e.ups),
          }}
          fields={[
            {
              name: "dispatcherLink",
              label: t("dispatcherLink"),
              kind: "select",
              required: true,
              options: states,
            },
            {
              name: "dispatcherLinkType",
              label: t("linkType"),
              kind: "select",
              required: true,
              options: [
                ...DISPATCHER_LINK_TYPES.map((v) => ({ value: v, label: t(`types.${v}`) })),
                { value: "unknown", label: t("states.unknown") },
              ],
              when: (v) => v.dispatcherLink === "yes",
            },
            {
              name: "ups",
              label: t("ups"),
              kind: "select",
              required: true,
              hint: t("upsHint"),
              options: states,
            },
          ]}
          action={setElevatorLinkUpsAction}
          success={t("saved")}
        />
      ) : null}
    </Card>
  );
}
