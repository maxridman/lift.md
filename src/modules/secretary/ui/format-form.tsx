"use client";

import { useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import { SchemaFormDrawer } from "@/ui";

import { LENGTHS, LOCALES, MAX_INSTRUCTIONS, MODELS, TONES, VOICE_MODELS } from "../engine/limits";
import type { saveMyFormatSchema, savePersonSchema } from "../schemas";
import type { PersonSettings } from "../service/settings";

export function useChoices() {
  const t = useTranslations("secretary.settings");
  return {
    tones: TONES.map((value) => ({ value, label: t(`tones.${value}`) })),
    lengths: LENGTHS.map((value) => ({ value, label: t(`lengths.${value}`) })),
    voiceModels: VOICE_MODELS.map((value) => ({ value, label: t(`voiceModels.${value}`) })),
    models: MODELS.map((value) => ({ value, label: t(`models.${value}`) })),
    languages: LOCALES.map((value) => ({ value, label: t(`languages.${value}`) })),
  };
}

/** What differs from the usual way, in one line. */
export function useFormatSummary(f: PersonSettings | null): string {
  const t = useTranslations("secretary.settings");
  const own = f
    ? [
        f.language && t(`languages.${f.language}`),
        ...[f.addressRo, f.addressRu, f.addressEn].filter(Boolean).map((a) => `“${a}”`),
        f.tone && t(`tones.${f.tone}`),
        f.answerLength && t(`lengths.${f.answerLength}`),
        f.jokes !== null && t(f.jokes ? "withJokes" : "withoutJokes"),
        f.instructions && t("ownInstructions"),
      ].filter(Boolean)
    : [];
  return own.length ? own.join(" · ") : t("asEveryone");
}

/** The form behind the Global Admin's list and the person's own profile. */
export function FormatForm({
  title,
  intro,
  format: f,
  schema,
  extra,
  action,
  onClose,
}: {
  title: string;
  intro: string;
  format: PersonSettings | null;
  schema: typeof savePersonSchema | typeof saveMyFormatSchema;
  /** Values without a field, such as whose format it is. */
  extra?: { userId: string };
  action: (values: unknown) => Promise<ActionResult<unknown>>;
  onClose: () => void;
}) {
  const t = useTranslations("secretary.settings");
  const choices = useChoices();
  const usual = { value: "", label: t("asEveryone") };
  return (
    <SchemaFormDrawer
      open
      onOpenChange={(o) => !o && onClose()}
      formId="secretary-person"
      title={title}
      intro={intro}
      schema={schema}
      defaults={{
        ...extra,
        language: f?.language ?? "",
        addressRo: f?.addressRo ?? "",
        addressRu: f?.addressRu ?? "",
        addressEn: f?.addressEn ?? "",
        tone: f?.tone ?? "",
        answerLength: f?.answerLength ?? "",
        jokes: f?.jokes == null ? "" : f.jokes ? "yes" : "no",
        instructions: f?.instructions ?? "",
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
        {
          name: "instructions",
          label: t("instructions"),
          kind: "textarea",
          hint: t("personInstructionsHint", { max: MAX_INSTRUCTIONS }),
        },
      ]}
      action={action}
      success={t("personSaved")}
    />
  );
}
