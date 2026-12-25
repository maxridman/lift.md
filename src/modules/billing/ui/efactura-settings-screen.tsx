"use client";

import { KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  Card,
  DateText,
  DescriptionList,
  EmptyState,
  PageHeader,
  SchemaFormDrawer,
} from "@/ui";

import { EFACTURA_TEST_ENDPOINT } from "../efactura/endpoint";
import { efacturaSettingsSchema } from "../schemas";
import type { EFacturaSettings } from "../service/efactura";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * The e-Factura API user (M2 phase 10, ADR-054). The password is write-only:
 * the page never receives it, and leaving the field empty keeps the stored
 * one. Admins with admin.integrations.manage only.
 */
export function EFacturaSettingsScreen({
  settings,
  save,
}: {
  settings: EFacturaSettings;
  save: Action;
}) {
  const t = useTranslations("billing.efactura");
  const tn = useTranslations("nav");
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("title") }]}
        actions={
          <Button
            data-guide="efactura.edit"
            variant={settings.configured ? "secondary" : "primary"}
            iconLeft={<KeyRound />}
            onClick={() => setOpen(true)}
          >
            {settings.configured ? t("edit") : t("add")}
          </Button>
        }
      />
      <div className="flex flex-col gap-section">
        {settings.mode === "fake" ? <Alert tone="warning" title={t("fakeMode")} /> : null}
        <Card>
          {settings.configured ? (
            <DescriptionList
              columns={2}
              items={[
                { label: t("fields.username"), value: settings.username ?? "—" },
                { label: t("fields.endpoint"), value: settings.endpoint ?? "—", wide: true },
                { label: t("fields.password"), value: t("passwordStored") },
                {
                  label: t("updatedAt"),
                  value: settings.updatedAt ? (
                    <DateText value={settings.updatedAt} format="datetime" />
                  ) : (
                    "—"
                  ),
                },
              ]}
            />
          ) : (
            <EmptyState title={t("empty")} description={t("emptyHint")} />
          )}
        </Card>
      </div>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="efactura-settings"
          title={settings.configured ? t("edit") : t("add")}
          intro={t("intro")}
          schema={efacturaSettingsSchema}
          defaults={{
            username: settings.username ?? "",
            password: "",
            endpoint: settings.endpoint ?? EFACTURA_TEST_ENDPOINT,
          }}
          fields={[
            { name: "username", label: t("fields.username"), required: true },
            {
              name: "password",
              label: t("fields.password"),
              kind: "password",
              required: !settings.configured,
              hint: settings.configured ? t("passwordHint") : undefined,
            },
            {
              name: "endpoint",
              label: t("fields.endpoint"),
              required: true,
              hint: t("endpointHint"),
            },
          ]}
          action={save}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
