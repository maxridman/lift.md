import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { getSecretaryUse } from "@/modules/assistant";
import { currentActor } from "@/modules/identity";
import { getSecretaryOverview } from "@/modules/secretary";
import { SecretarySettingsScreen } from "@/modules/secretary/ui/secretary-settings-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import {
  savePersonFormatAction,
  saveSecretaryBudgetAction,
  saveSecretarySettingsAction,
} from "./actions";

export const dynamic = "force-dynamic";

/** Settings, Voice Secretary: her character, each person's format, the cost (secretary.manage, ADR-123). */
export default async function SecretarySettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "secretary.manage")) notFound();
  const [overview, use] = await Promise.all([
    getSecretaryOverview(getDb(), actor),
    getSecretaryUse(getDb(), actor),
  ]);
  return (
    <SecretarySettingsScreen
      overview={overview}
      use={use}
      actions={{
        settings: saveSecretarySettingsAction,
        person: savePersonFormatAction,
        budget: saveSecretaryBudgetAction,
      }}
    />
  );
}
