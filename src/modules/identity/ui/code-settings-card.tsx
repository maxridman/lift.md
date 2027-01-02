"use client";

import { useTranslations } from "next-intl";

import { Badge, Card } from "@/ui";

import type { MyCodeSettings } from "../service/code-settings";

/**
 * "Sign-in codes" on the profile (ADR-069), for roles that need a code: says
 * where codes go. Email first; the sign-in page offers SMS to everyone whose
 * phone is in the CRM (Max 2027-01-02). Only an admin changes the phone.
 */
export function CodeSettingsCard({ settings }: { settings: MyCodeSettings }) {
  const t = useTranslations("codeSettings");
  const bySms = settings.phone !== null && settings.smsAvailable;
  return (
    <Card
      title={t("title")}
      description={t("description")}
      actions={<Badge tone={bySms ? "info" : "neutral"}>{bySms ? t("bySms") : t("byEmail")}</Badge>}
    >
      <p className={bySms ? "text-body" : "text-body text-text-muted"}>
        {settings.phone === null
          ? t("noPhone")
          : settings.smsAvailable
            ? t("smsTo", { phone: settings.phone })
            : t("smsNotSetUp")}
      </p>
    </Card>
  );
}
