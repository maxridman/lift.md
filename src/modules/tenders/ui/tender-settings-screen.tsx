"use client";

import { Pencil, Plus, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  DescriptionList,
  PageHeader,
  SchemaFormDrawer,
  Switch,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { MAX_LOOKBACK_DAYS, RULE_KINDS } from "../engine/tenders";
import { addRuleSchema, updateTenderSettingsSchema } from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface TenderSettingsView {
  version: number;
  lookbackDays: number;
  platforms: string[];
  rules: { id: string; kind: (typeof RULE_KINDS)[number]; value: string; active: boolean }[];
  sync: {
    running: boolean;
    lastOkAt: string | null;
    finishedAt: string | null;
    lastError: string | null;
    counts: {
      read: number;
      matched: number;
      created: number;
      updated: number;
      failed: number;
    } | null;
  };
  /** Whether the worker reads MTender at all (TENDER_FEED). */
  feedOn: boolean;
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [200],
  defaultPageSize: 200,
});

/**
 * Administration > Settings > Tenders (ADR-095, tenders.settings): what the
 * daily read looks for (CPV codes and keywords), how far back the first
 * read goes, the bid platforms, and "Run Now".
 */
export function TenderSettingsScreen({
  settings,
  actions,
}: {
  settings: TenderSettingsView;
  actions: { update: Action; addRule: Action; setRuleActive: Action; runNow: Action };
}) {
  const t = useTranslations("tenders.settings");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [dialog, setDialog] = useState<null | "edit" | "rule">(null);
  const close = (o: boolean) => !o && setDialog(null);
  const s = settings.sync;

  const columns: SortableColumn<TenderSettingsView["rules"][number]>[] = [
    {
      id: "value",
      header: t("value"),
      card: "title",
      hideable: false,
      sortValue: (r) => r.value,
      cell: (r) => <span className="font-medium">{r.value}</span>,
    },
    {
      id: "kind",
      header: t("kind"),
      card: "subtitle",
      sortValue: (r) => t(`kinds.${r.kind}`),
      cell: (r) => t(`kinds.${r.kind}`),
    },
    {
      id: "active",
      header: t("active"),
      card: "badge",
      sortValue: (r) => r.active,
      cell: (r) => (
        <Switch
          data-guide="tenders.rule-switch"
          checked={r.active}
          aria-label={t("activeFor", { value: r.value })}
          onCheckedChange={(active) =>
            void run(
              () => actions.setRuleActive({ id: r.id, active }),
              active ? t("switchedOn") : t("switchedOff"),
            )
          }
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[
          { label: tn("groupAdmin") },
          { label: tn("groupSettings") },
          { label: t("title") },
        ]}
        actions={
          <Button
            variant="secondary"
            iconLeft={<RefreshCw />}
            disabled={!settings.feedOn || s.running}
            onClick={() => void run(() => actions.runNow({}), t("queued"))}
          >
            {t("runNow")}
          </Button>
        }
      />
      <div className="flex flex-col gap-6">
        {!settings.feedOn ? <Alert tone="warning" title={t("feedOff")} /> : null}
        {s.lastError ? (
          <Alert tone="danger" title={t("lastError")}>
            {s.lastError}
          </Alert>
        ) : null}
        <Card title={t("lastRun")}>
          <DescriptionList
            items={[
              {
                label: t("lastOk"),
                value: s.lastOkAt ? <DateText value={s.lastOkAt} format="datetime" /> : "—",
              },
              {
                label: t("finished"),
                value: s.running ? (
                  t("running")
                ) : s.finishedAt ? (
                  <DateText value={s.finishedAt} format="datetime" />
                ) : (
                  "—"
                ),
              },
              {
                label: t("counts"),
                value: s.counts ? t("countsValue", s.counts) : "—",
                wide: true,
              },
            ]}
          />
        </Card>
        <Card
          title={t("general")}
          actions={
            <Button
              data-guide="tenders.settings-edit"
              variant="secondary"
              size="sm"
              iconLeft={<Pencil />}
              onClick={() => setDialog("edit")}
            >
              {t("edit")}
            </Button>
          }
        >
          <DescriptionList
            items={[
              { label: t("lookbackDays"), value: t("days", { count: settings.lookbackDays }) },
              { label: t("platforms"), value: settings.platforms.join(", ") },
            ]}
          />
        </Card>
        <DataTable
          tableId="tender-rules"
          label={t("rules")}
          columns={columns}
          rows={settings.rules}
          getRowId={(r) => r.id}
          state={state}
          onStateChange={setState}
          status="ready"
          empty={{ title: t("noRules") }}
          toolbar={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-secondary text-text-muted">{t("rulesHint")}</p>
              <Button
                data-guide="tenders.rule-new"
                iconLeft={<Plus />}
                onClick={() => setDialog("rule")}
              >
                {t("addRule")}
              </Button>
            </div>
          }
        />
      </div>
      {dialog === "edit" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="tender-settings"
          title={t("general")}
          schema={updateTenderSettingsSchema}
          defaults={{
            version: settings.version,
            lookbackDays: settings.lookbackDays,
            platforms: settings.platforms.join("\n"),
          }}
          fields={[
            {
              name: "lookbackDays",
              label: t("lookbackDays"),
              kind: "int",
              required: true,
              hint: t("lookbackHint", { max: MAX_LOOKBACK_DAYS }),
            },
            {
              name: "platforms",
              label: t("platforms"),
              kind: "textarea",
              required: true,
              hint: t("platformsHint"),
            },
          ]}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
      {dialog === "rule" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="tender-rule"
          title={t("addRule")}
          intro={t("ruleIntro")}
          schema={addRuleSchema}
          defaults={{ kind: "keyword" }}
          fields={[
            {
              name: "kind",
              label: t("kind"),
              kind: "select",
              required: true,
              options: RULE_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })),
            },
            { name: "value", label: t("value"), required: true, hint: t("valueHint") },
          ]}
          action={actions.addRule}
          success={t("ruleAdded")}
        />
      ) : null}
    </>
  );
}
