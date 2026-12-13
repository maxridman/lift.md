"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { FieldValues } from "react-hook-form";

import { useRouter } from "@/i18n/navigation";
import { type FormFiller, SchemaFormDrawer, useToast } from "@/ui";

import { createClientAction } from "../actions";
import { createClientFormSchema } from "../schemas";
import { clientDefaults, newClientFields } from "./client-fields";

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
