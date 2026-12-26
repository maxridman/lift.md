"use client";

import { UserPlus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, Card, DateText, IconButton, SchemaFormDrawer, useActionRunner } from "@/ui";

import { assignmentChangeSchema } from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface AssigneeView {
  userId: string;
  name: string;
  assignedAt: string;
}

/**
 * Technicians of an elevator (M5, OQ-26): who looks after it. Their lifts
 * come first in the Telegram bot's picker and in /mylifts. Add and remove
 * show only with servicing.assignment.write; the service checks again.
 */
export function AssigneesCard({
  elevatorId,
  assignees,
  staff,
  assign,
  unassign,
}: {
  elevatorId: string;
  assignees: AssigneeView[];
  /** Field staff who can be assigned; present only for those who may change assignments. */
  staff?: { id: string; name: string }[];
  assign?: Action;
  unassign?: Action;
}) {
  const t = useTranslations("servicing.assignees");
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  const free = (staff ?? []).filter((s) => !assignees.some((a) => a.userId === s.id));

  return (
    <Card
      title={t("title")}
      aria-label={t("title")}
      actions={
        assign && free.length > 0 ? (
          <Button
            data-guide="elevators.assign"
            size="sm"
            variant="secondary"
            iconLeft={<UserPlus />}
            onClick={() => setOpen(true)}
          >
            {t("add")}
          </Button>
        ) : null
      }
    >
      {assignees.length === 0 ? (
        <p className="text-secondary text-text-muted">{t("none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {assignees.map((a) => (
            <li key={a.userId} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
              <span className="text-secondary text-text-muted">
                {t("since")} <DateText value={a.assignedAt} />
              </span>
              {unassign ? (
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={t("remove", { name: a.name })}
                  onClick={() =>
                    void run(
                      () => unassign({ userId: a.userId, elevatorIds: [elevatorId] }),
                      t("removed"),
                    ).catch(() => undefined)
                  }
                >
                  <X />
                </IconButton>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {open && assign ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="elevator-assign"
          title={t("add")}
          intro={t("addIntro")}
          schema={assignmentChangeSchema}
          defaults={{ elevatorIds: [elevatorId] }}
          fields={[
            {
              name: "userId",
              label: t("person"),
              kind: "select",
              required: true,
              options: free.map((s) => ({ value: s.id, label: s.name })),
            },
          ]}
          action={assign}
          success={t("added")}
        />
      ) : null}
    </Card>
  );
}
