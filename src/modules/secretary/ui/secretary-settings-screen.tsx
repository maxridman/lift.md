"use client";

import { Pencil, SlidersHorizontal, Wallet } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import type { LineUse } from "@/modules/assistant";
import { saveBudgetSchema } from "@/modules/assistant/schemas";
import { SpendTable } from "@/modules/assistant/ui/spend-table";
import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  Card,
  DescriptionList,
  EmptyState,
  type FieldSpec,
  IconButton,
  KpiCard,
  PageHeader,
  ProgressBar,
  SchemaFormDrawer,
} from "@/ui";

import { LENGTHS, LOCALES, MAX_INSTRUCTIONS, MODELS, TONES } from "../engine/limits";
import { savePersonSchema, saveSettingsSchema } from "../schemas";
import type { SecretaryOverview } from "../service/settings";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type Person = SecretaryOverview["people"][number];
type Open = null | "settings" | "budget" | Person;

export interface SecretarySettingsProps {
  overview: SecretaryOverview;
  use: LineUse;
  actions: { settings: Action; person: Action; budget: Action };
}

/**
 * Settings, Voice Secretary (ADR-123): one character and voice for everyone,
 * how she speaks with each person, what she could not answer, and the cost.
 */
export function SecretarySettingsScreen({ overview, use, actions }: SecretarySettingsProps) {
  const t = useTranslations("secretary.settings");
  const tn = useTranslations("nav");
  const format = useFormatter();
  const [open, setOpen] = useState<Open>(null);
  const { settings, people, totals, unanswered } = overview;
  const usd = (value: number, digits: number) =>
    format.number(value, { style: "currency", currency: "USD", minimumFractionDigits: digits });
  const spent = use.spentMicroUsd / 1_000_000;
  const percent = (hundredths: number) =>
    format.number(hundredths / 100, { style: "percent", maximumFractionDigits: 0 });
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <>
            <Button
              data-guide="secretary.budget"
              variant="secondary"
              iconLeft={<Wallet />}
              onClick={() => setOpen("budget")}
            >
              {t("changeBudget")}
            </Button>
            <Button
              data-guide="secretary.character"
              iconLeft={<SlidersHorizontal />}
              onClick={() => setOpen("settings")}
            >
              {t("changeCharacter")}
            </Button>
          </>
        }
      />
      {spent >= use.budgetUsd ? <Alert tone="warning" title={t("reached")} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={t("spent")}
          value={usd(spent, 2)}
          hint={
            <span className="flex w-full flex-col gap-2">
              {t("ofBudget", { budget: usd(use.budgetUsd, 0) })}
              <ProgressBar
                value={use.budgetUsd ? spent / use.budgetUsd : 1}
                label={t("budgetUsed")}
                className="w-full max-w-40"
              />
            </span>
          }
        />
        <KpiCard label={t("calls")} value={totals.calls} hint={t("thisMonth")} />
        <KpiCard
          label={t("minutes")}
          value={Math.ceil(totals.seconds / 60)}
          hint={t("thisMonth")}
        />
        <KpiCard label={t("questions")} value={totals.questions} hint={t("thisMonth")} />
      </div>
      <Card title={t("character")} description={t("characterHint")}>
        <DescriptionList
          columns={3}
          items={[
            { label: t("nameRo"), value: settings.nameRo },
            { label: t("nameRu"), value: settings.nameRu },
            { label: t("nameEn"), value: settings.nameEn },
            { label: t("tone"), value: t(`tones.${settings.tone}`) },
            { label: t("answerLength"), value: t(`lengths.${settings.answerLength}`) },
            { label: t("jokes"), value: t(settings.jokes ? "yes" : "no") },
            { label: t("voiceId"), value: settings.voiceId ?? t("standardVoice") },
            { label: t("speed"), value: percent(settings.speed) },
            { label: t("stability"), value: percent(settings.stability) },
            { label: t("model"), value: t(`models.${settings.model}`) },
            ...(settings.instructions
              ? [{ label: t("instructions"), value: settings.instructions, wide: true }]
              : []),
          ]}
        />
      </Card>
      <Card title={t("people")} description={t("peopleHint")}>
        {people.length === 0 ? (
          <EmptyState title={t("noPeople")} description={t("noPeopleHint")} />
        ) : (
          <ul className="divide-y divide-border" data-guide="secretary.people">
            {people.map((person) => (
              <PersonItem key={person.id} person={person} onEdit={() => setOpen(person)} />
            ))}
          </ul>
        )}
      </Card>
      <Card title={t("unanswered")} description={t("unansweredHint")}>
        {unanswered.length === 0 ? (
          <EmptyState title={t("noUnanswered")} />
        ) : (
          <ul className="divide-y divide-border">
            {unanswered.map((q) => (
              <li key={q.id} className="flex flex-col gap-0.5 py-2">
                <span className="text-body text-text">{q.question}</span>
                <span className="text-secondary text-text-muted">
                  {format.dateTime(q.at, { dateStyle: "medium", timeStyle: "short" })}
                  {" · "}
                  {t(`languages.${q.locale}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t("lines")}>
        <SpendTable lines={use.lines} hint={t("noLinesHint")} />
      </Card>
      {open === "budget" ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setOpen(null)}
          formId="secretary-budget"
          title={t("changeBudget")}
          intro={t("budgetIntro")}
          schema={saveBudgetSchema}
          defaults={{ line: "secretary", monthlyBudgetUsd: use.budgetUsd, version: use.version }}
          fields={[
            {
              name: "monthlyBudgetUsd",
              label: t("budget"),
              kind: "int",
              required: true,
              hint: t("budgetHint"),
            },
          ]}
          action={actions.budget}
          success={t("budgetSaved")}
        />
      ) : null}
      {open === "settings" ? (
        <CharacterForm
          settings={settings}
          action={actions.settings}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open && typeof open === "object" ? (
        <PersonForm person={open} action={actions.person} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}

/** One person and what differs for them from the usual way. */
function PersonItem({ person, onEdit }: { person: Person; onEdit: () => void }) {
  const t = useTranslations("secretary.settings");
  const f = person.format;
  const own = f
    ? [
        f.language && t(`languages.${f.language}`),
        ...[f.addressRo, f.addressRu, f.addressEn].filter(Boolean).map((a) => `“${a}”`),
        f.tone && t(`tones.${f.tone}`),
        f.answerLength && t(`lengths.${f.answerLength}`),
        f.jokes !== null && t(f.jokes ? "withJokes" : "withoutJokes"),
      ].filter(Boolean)
    : [];
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body text-text">{person.name}</span>
        <span className="text-secondary text-text-muted">
          {own.length ? own.join(" · ") : t("asEveryone")}
        </span>
      </span>
      <IconButton label={t("editPerson", { name: person.name })} onClick={onEdit}>
        <Pencil />
      </IconButton>
    </li>
  );
}

function useChoices() {
  const t = useTranslations("secretary.settings");
  return {
    tones: TONES.map((value) => ({ value, label: t(`tones.${value}`) })),
    lengths: LENGTHS.map((value) => ({ value, label: t(`lengths.${value}`) })),
    models: MODELS.map((value) => ({ value, label: t(`models.${value}`) })),
    languages: LOCALES.map((value) => ({ value, label: t(`languages.${value}`) })),
  };
}

function CharacterForm({
  settings,
  action,
  onClose,
}: {
  settings: SecretaryOverview["settings"];
  action: Action;
  onClose: () => void;
}) {
  const t = useTranslations("secretary.settings");
  const choices = useChoices();
  const fields: FieldSpec[] = [
    { name: "nameRo", label: t("nameRo"), required: true },
    { name: "nameRu", label: t("nameRu"), required: true },
    { name: "nameEn", label: t("nameEn"), required: true },
    { name: "tone", label: t("tone"), kind: "select", options: choices.tones, required: true },
    {
      name: "answerLength",
      label: t("answerLength"),
      kind: "select",
      options: choices.lengths,
      required: true,
    },
    { name: "jokes", label: t("jokesField"), kind: "checkbox" },
    {
      name: "instructions",
      label: t("instructions"),
      kind: "textarea",
      hint: t("instructionsHint", { max: MAX_INSTRUCTIONS }),
    },
    { name: "voiceId", label: t("voiceId"), hint: t("voiceIdHint") },
    { name: "speed", label: t("speedField"), kind: "int", required: true, hint: t("speedHint") },
    {
      name: "stability",
      label: t("stabilityField"),
      kind: "int",
      required: true,
      hint: t("stabilityHint"),
    },
    {
      name: "model",
      label: t("model"),
      kind: "select",
      options: choices.models,
      required: true,
      hint: t("modelHint"),
    },
  ];
  return (
    <SchemaFormDrawer
      open
      onOpenChange={(o) => !o && onClose()}
      formId="secretary-character"
      title={t("changeCharacter")}
      intro={t("characterIntro")}
      schema={saveSettingsSchema}
      defaults={{ ...settings, voiceId: settings.voiceId ?? "" }}
      fields={fields}
      action={action}
      success={t("characterSaved")}
    />
  );
}

function PersonForm({
  person,
  action,
  onClose,
}: {
  person: Person;
  action: Action;
  onClose: () => void;
}) {
  const t = useTranslations("secretary.settings");
  const choices = useChoices();
  const usual = { value: "", label: t("asEveryone") };
  const f = person.format;
  return (
    <SchemaFormDrawer
      open
      onOpenChange={(o) => !o && onClose()}
      formId="secretary-person"
      title={person.name}
      intro={t("personIntro")}
      schema={savePersonSchema}
      defaults={{
        userId: person.id,
        language: f?.language ?? "",
        addressRo: f?.addressRo ?? "",
        addressRu: f?.addressRu ?? "",
        addressEn: f?.addressEn ?? "",
        tone: f?.tone ?? "",
        answerLength: f?.answerLength ?? "",
        jokes: f?.jokes == null ? "" : f.jokes ? "yes" : "no",
        version: f?.version ?? 0,
      }}
      fields={[
        {
          name: "language",
          label: t("language"),
          kind: "select",
          options: [{ value: "", label: t("crmLanguage") }, ...choices.languages],
        },
        { name: "addressRo", label: t("addressRo"), hint: t("addressHint") },
        { name: "addressRu", label: t("addressRu") },
        { name: "addressEn", label: t("addressEn") },
        { name: "tone", label: t("tone"), kind: "select", options: [usual, ...choices.tones] },
        {
          name: "answerLength",
          label: t("answerLength"),
          kind: "select",
          options: [usual, ...choices.lengths],
        },
        {
          name: "jokes",
          label: t("jokes"),
          kind: "select",
          options: [
            usual,
            { value: "yes", label: t("withJokes") },
            { value: "no", label: t("withoutJokes") },
          ],
        },
      ]}
      action={action}
      success={t("personSaved")}
    />
  );
}
