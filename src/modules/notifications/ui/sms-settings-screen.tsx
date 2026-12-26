"use client";

import { KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  DateText,
  DescriptionList,
  EmptyState,
  PageHeader,
  SchemaFormDrawer,
} from "@/ui";

import { smsSettingsSchema } from "../schemas";
import type { SmsSettings } from "../service/sms";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Admin, SMS (Phase 5, ADR-069): the sms.md account that sends sign-in codes
 * by SMS. The token is write-only: the page never receives it, and leaving the
 * field empty keeps the stored one. admin.integrations.manage only.
 */
export function SmsSettingsScreen({ settings, save }: { settings: SmsSettings; save: Action }) {
  const t = useTranslations("smsSettings");
  const tn = useTranslations("nav");
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <Button
            data-guide="sms.edit"
            variant={settings.configured ? "secondary" : "primary"}
            iconLeft={<KeyRound />}
            onClick={() => setOpen(true)}
          >
            {settings.configured ? t("edit") : t("add")}
          </Button>
        }
      />
      <Card>
        {settings.configured ? (
          <DescriptionList
            columns={2}
            items={[
              { label: t("fields.sender"), value: settings.sender ?? "—" },
              { label: t("fields.token"), value: t("tokenStored") },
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
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="sms-settings"
          title={settings.configured ? t("edit") : t("add")}
          intro={t("intro")}
          schema={smsSettingsSchema}
          defaults={{ token: "", sender: settings.sender ?? "LIFTMD" }}
          fields={[
            {
              name: "token",
              label: t("fields.token"),
              kind: "password",
              required: !settings.configured,
              hint: settings.configured ? t("tokenHint") : undefined,
            },
            { name: "sender", label: t("fields.sender"), required: true, hint: t("senderHint") },
          ]}
          action={save}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
