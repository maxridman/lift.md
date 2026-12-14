"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { FieldValues } from "react-hook-form";

import { useRouter } from "@/i18n/navigation";
import { type FormFiller, SchemaFormDrawer, type SchemaFormDrawerProps, useToast } from "@/ui";

import { createClientAction } from "../actions";
import { createClientFormSchema, createClientWithBuildingSchema } from "../schemas";
import { buildingFields, clientDefaults, newClientFields } from "./client-fields";

/**
 * The New Client form (register.client.write): the client fields plus the
 * administrator from the state register. `createClient` validates, audits and
 * keeps the IDNO unique (`idno_taken`). Shared by the Clients list (with the
 * register picker as `lead`) and the Company Search page ("Add as Client",
 * prefilled through `defaults`). Mount it when it opens: defaults are read once.
 */
export function NewClientDrawer({
  onOpenChange,
  defaults,
  lead,
}: {
  onOpenChange: (open: boolean) => void;
  /** Starting values, e.g. `companyPrefill(...)`; the rest stay empty. */
  defaults?: FieldValues;
  lead?: (filler: FormFiller) => ReactNode;
}) {
  const t = useTranslations("register");
  const router = useRouter();
  const toast = useToast();
  return (
    <SchemaFormDrawer<{ id: string; warnings?: string[] }>
      open
      onOpenChange={onOpenChange}
      formId="create-client"
      title={t("clients.new")}
      schema={createClientFormSchema}
      defaults={clientDefaults({ administrator: "", ...defaults })}
      fields={newClientFields(t)}
      lead={lead}
      action={createClientAction}
      success={t("client.created")}
      onDone={(v) => {
        if (v.warnings?.includes("idno_check_digit")) {
          toast.add({ tone: "warning", title: t("client.idnoWarning") });
        }
        router.push(`/register/clients/${v.id}`);
      }}
    />
  );
}

/** What the client-and-building form sends; the caller's action adds its own ids. */
export type ClientWithBuildingResult = { id: string; buildingId: string; warnings?: string[] };

/**
 * A new client and its first building in one form (Sales > Qualify, Max
 * 2026-12-14): the New Client fields (with the state-register picker as
 * `lead`) and the building's type and address. `action` decides what else
 * happens, e.g. qualifying the lead with the new building; it must be an
 * idempotent action (the form sends a key). Mount it when it
 * opens: defaults are read once.
 */
export function NewClientBuildingDrawer({
  onOpenChange,
  title,
  intro,
  defaults,
  lead,
  action,
  success,
  onDone,
}: {
  onOpenChange: (open: boolean) => void;
  title: string;
  intro?: string;
  /** Starting values, e.g. the lead's prospect name and phone. */
  defaults?: FieldValues;
  lead?: (filler: FormFiller) => ReactNode;
  action: SchemaFormDrawerProps<ClientWithBuildingResult>["action"];
  success: string;
  onDone?: (v: ClientWithBuildingResult) => void;
}) {
  const t = useTranslations("register");
  const toast = useToast();
  const skip = new Set(["externalRef", "notes"]);
  return (
    <SchemaFormDrawer<ClientWithBuildingResult>
      open
      onOpenChange={onOpenChange}
      formId="create-client-building"
      title={title}
      intro={intro}
      schema={createClientWithBuildingSchema}
      defaults={clientDefaults({
        administrator: "",
        type: "residential",
        addressLine: "",
        locality: "Chișinău",
        district: "",
        name: "",
        ...defaults,
      })}
      fields={[...newClientFields(t).filter((f) => !skip.has(f.name)), ...buildingFields(t, true)]}
      lead={lead}
      action={action}
      success={success}
      idempotent
      onDone={(v) => {
        if (v.warnings?.includes("idno_check_digit")) {
          toast.add({ tone: "warning", title: t("client.idnoWarning") });
        }
        onDone?.(v);
      }}
    />
  );
}
