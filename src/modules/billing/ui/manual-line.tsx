"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, ConfirmDialog, SchemaFormDrawer, useActionRunner } from "@/ui";

import { addManualChargeSchema } from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Manual lines on a statement (M2 phase 9): work the engine can't know
 * about, added with a reason (`billing.statement.manual_line`). The draft is
 * regenerated right after; on an approved statement the line waits for a
 * correction.
 */
export function AddManualLineButton({
  statementId,
  elevators,
  add,
}: {
  statementId: string;
  elevators: { id: string; code: string }[];
  add: Action;
}) {
  const t = useTranslations("billing.manual");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" iconLeft={<Plus />} onClick={() => setOpen(true)}>
        {t("add")}
      </Button>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="manual-line"
          title={t("title")}
          intro={t("intro")}
          schema={addManualChargeSchema}
          defaults={{
            statementId,
            elevatorId: elevators[0]?.id ?? "",
            description: "",
            quantity: "1",
            unit: "buc",
            unitPriceBani: null,
            reason: "",
          }}
          fields={[
            {
              name: "elevatorId",
              label: t("elevator"),
              kind: "select",
              required: true,
              options: elevators.map((e) => ({ value: e.id, label: e.code })),
            },
            { name: "description", label: t("description"), required: true },
            { name: "quantity", label: t("quantity"), required: true },
            { name: "unit", label: t("unit"), required: true },
            { name: "unitPriceBani", label: t("unitPrice"), kind: "money", required: true },
            { name: "reason", label: t("reason"), kind: "textarea", required: true },
          ]}
          action={add}
          success={t("added")}
        />
      ) : null}
    </>
  );
}

export function RemoveManualLineButton({ chargeId, remove }: { chargeId: string; remove: Action }) {
  const t = useTranslations("billing.manual");
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t("remove")}
        title={t("remove")}
        onClick={() => setOpen(true)}
      >
        <Trash2 />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title={t("removeTitle")}
        description={t("removeDescription")}
        confirmLabel={t("remove")}
        requireReason
        onConfirm={async (reason) => {
          await run(() => remove({ chargeId, reason }), t("removed"));
        }}
      />
    </>
  );
}
