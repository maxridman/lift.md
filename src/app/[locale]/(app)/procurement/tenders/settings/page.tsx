import { getTenderSettings, type RuleKind } from "@/modules/tenders";
import {
  TenderSettingsScreen,
  type TenderSettingsView,
} from "@/modules/tenders/ui/tender-settings-screen";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

import {
  addTenderRuleAction,
  requestTenderSyncAction,
  setTenderRuleActiveAction,
  updateTenderSettingsAction,
} from "../actions";
import { iso, tendersActor } from "../_lib";

export const dynamic = "force-dynamic";

/** Administration > Settings > Tenders (tenders.settings, ADR-095). */
export default async function TenderSettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const actor = await tendersActor(locale, "tenders.settings");
  const { setting, rules, sync, running } = await getTenderSettings(getDb(), actor);
  return (
    <TenderSettingsScreen
      actions={{
        update: updateTenderSettingsAction,
        addRule: addTenderRuleAction,
        setRuleActive: setTenderRuleActiveAction,
        runNow: requestTenderSyncAction,
      }}
      settings={{
        version: setting.version,
        lookbackDays: setting.lookbackDays,
        platforms: setting.platforms,
        feedOn: serverEnv().TENDER_FEED !== "off",
        rules: rules
          .map((r) => ({ id: r.id, kind: r.kind as RuleKind, value: r.value, active: r.active }))
          .sort((a, b) => a.kind.localeCompare(b.kind) || a.value.localeCompare(b.value)),
        sync: {
          running,
          lastOkAt: iso(sync.lastOkAt),
          finishedAt: iso(sync.finishedAt),
          lastError: sync.lastError,
          counts: (sync.lastCounts as TenderSettingsView["sync"]["counts"]) ?? null,
        },
      }}
    />
  );
}
