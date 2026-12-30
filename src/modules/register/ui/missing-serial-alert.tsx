"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Button, SchemaFormDrawer } from "@/ui";

import { addElevatorSerialAction } from "../actions";
import { addElevatorSerialSchema } from "../schemas";
import type { ElevatorDetail } from "../service/queries";

/**
 * Reminds of the serial number on every elevator in use that has none, and
 * lets field and office staff add it there (Max, 2026-12-30). It never blocks
 * other work: the number is often known only after the first visit.
 */
export function MissingSerialAlert({
  elevator: e,
  canAdd,
}: {
  elevator: Pick<ElevatorDetail, "id" | "internalCode" | "serialNo" | "status" | "archived">;
  /** `register.elevator.serial`. */
  canAdd: boolean;
}) {
  const t = useTranslations("register.elevator");
  const [open, setOpen] = useState(false);
  if (e.serialNo || e.archived || e.status !== "active") return null;
  return (
    <>
      <Alert tone="warning" title={t("serialMissing.title")}>
        <p>{t("serialMissing.body")}</p>
        {canAdd ? (
          <Button variant="secondary" className="mt-2" onClick={() => setOpen(true)}>
            {t("serialMissing.add")}
          </Button>
        ) : null}
      </Alert>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="add-serial"
          title={t("serialMissing.add")}
          description={e.internalCode}
          schema={addElevatorSerialSchema}
          defaults={{ elevatorId: e.id, serialNo: "" }}
          fields={[
            {
              name: "serialNo",
              label: t("serialNo"),
              hint: t("serialNoHint"),
              required: true,
            },
          ]}
          action={addElevatorSerialAction}
          success={t("serialMissing.saved")}
        />
      ) : null}
    </>
  );
}
