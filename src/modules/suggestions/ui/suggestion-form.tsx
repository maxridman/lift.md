"use client";

import { useLocale, useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import { type FieldSpec, SchemaFormDrawer } from "@/ui";

import {
  BUG_KIND,
  MAX_FILES,
  SUGGESTION_KINDS,
  SUGGESTION_URGENCIES,
  type SuggestionKind,
  textKeys,
} from "../engine/suggestions";
import { submitSuggestionSchema } from "../schemas";

const FILE_ACCEPT = "image/*,application/pdf,video/mp4,video/quicktime,audio/*";

/** The window a request is about, filled in when it is sent from that window's Help tab. */
export interface SuggestionWindow {
  pagePath: string | null;
  pageLabel: string | null;
  /** The kind to start with: "Report an Error" opens the form as an error report. */
  kind?: SuggestionKind;
}

/** The three texts, named for an error report or for an idea (textKeys). */
function textFields(t: (key: string) => string, bug: boolean): FieldSpec[] {
  const k = textKeys(bug ? BUG_KIND : "change");
  const when: FieldSpec["when"] = (v) => (v.kind === BUG_KIND) === bug;
  return [
    {
      name: "currentText",
      label: t(k.current),
      kind: "textarea",
      hint: t(`${k.current}Hint`),
      required: bug,
      when,
    },
    {
      name: "proposalText",
      label: t(k.proposal),
      kind: "textarea",
      required: true,
      hint: t(`${k.proposal}Hint`),
      when,
    },
    {
      name: "benefitText",
      label: t(k.benefit),
      kind: "textarea",
      hint: t(`${k.benefit}Hint`),
      when,
    },
  ];
}

/**
 * "Suggest an improvement" (ADR-100 part C): what kind, which window, how it
 * works now, how the sender sees it, why it helps, how urgent, and optional
 * screenshots, files or a voice note. An error report asks instead what
 * happened, what should have happened and the steps that lead to it.
 */
export function SuggestionFormDrawer({
  open,
  onOpenChange,
  window,
  action,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  window: SuggestionWindow;
  action: (values: unknown) => Promise<ActionResult<{ id: string; number: number }>>;
  onDone?: (sent: { id: string; number: number }) => void;
}) {
  const t = useTranslations("suggestions");
  const locale = useLocale();
  return (
    <SchemaFormDrawer
      open={open}
      onOpenChange={onOpenChange}
      formId="suggestion-submit"
      title={t("new")}
      intro={t("newIntro")}
      submitLabel={t("send")}
      schema={submitSuggestionSchema}
      defaults={{
        kind: window.kind ?? (window.pagePath ? "change" : "feature"),
        title: "",
        pagePath: window.pagePath,
        pageLabel: window.pageLabel ?? "",
        currentText: "",
        proposalText: "",
        benefitText: "",
        urgency: "normal",
        fileIds: [],
      }}
      fields={[
        {
          name: "kind",
          label: t("kind"),
          kind: "select",
          required: true,
          options: SUGGESTION_KINDS.map((k) => ({
            value: k,
            label: t(`kinds.${k}`),
            hint: t(`kindHints.${k}`),
          })).sort((a, b) => a.label.localeCompare(b.label, locale)),
        },
        { name: "pageLabel", label: t("window"), hint: t("windowHint") },
        { name: "title", label: t("title"), required: true, hint: t("titleHint") },
        ...textFields(t, true),
        ...textFields(t, false),
        {
          name: "urgency",
          label: t("urgency"),
          kind: "select",
          required: true,
          options: SUGGESTION_URGENCIES.map((u) => ({ value: u, label: t(`urgencies.${u}`) })),
        },
        {
          name: "fileIds",
          label: t("files"),
          kind: "files",
          hint: t("filesHint"),
          upload: {
            purpose: "suggestions.files",
            accept: FILE_ACCEPT,
            camera: true,
            voice: true,
            maxFiles: MAX_FILES,
          },
        },
      ]}
      action={action}
      success={t("sent")}
      idempotent
      onDone={onDone}
    />
  );
}
