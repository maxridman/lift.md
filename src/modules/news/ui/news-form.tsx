"use client";

import { useLocale, useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import { SchemaFormDrawer } from "@/ui";

import { NEWS_LOCALES, type NewsLocale, POST_KINDS, type PostAction } from "../engine/news";
import { savePostSchema } from "../schemas";

/** What the form starts with: empty for a new item, the post for an edit. */
export interface NewsFormValues {
  id: string | null;
  version: number | null;
  kind: "event" | "important";
  title: Partial<Record<NewsLocale, string>>;
  body: Partial<Record<NewsLocale, string>>;
  imageFileIds: string[];
  pinnedUntil: string | null;
}

const up = (l: NewsLocale) => (l === "ro" ? "Ro" : l === "ru" ? "Ru" : "En");

/**
 * The company news form (ADR-100 part B): kind, title and text in the
 * writer's language first (the other two optional), a picture, the pin date
 * for Important, and what to do: publishers publish or keep a draft,
 * everyone else proposes or keeps a draft.
 */
export function NewsFormDrawer({
  open,
  onOpenChange,
  values,
  canPublish,
  action,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  values: NewsFormValues;
  canPublish: boolean;
  action: (values: unknown) => Promise<ActionResult<{ id: string; status: string }>>;
  onDone?: (saved: { id: string; status: string }) => void;
}) {
  const t = useTranslations("news");
  const locale = useLocale() as NewsLocale;
  const order = [locale, ...NEWS_LOCALES.filter((l) => l !== locale)];
  const actions: PostAction[] = canPublish ? ["publish", "draft"] : ["propose", "draft"];
  const text = Object.fromEntries(
    NEWS_LOCALES.flatMap((l) => [
      [`title${up(l)}`, values.title[l] ?? ""],
      [`body${up(l)}`, values.body[l] ?? ""],
    ]),
  );
  return (
    <SchemaFormDrawer
      open={open}
      onOpenChange={onOpenChange}
      formId="news-post"
      title={values.id ? t("edit") : t("new")}
      intro={canPublish ? t("newIntroPublisher") : t("newIntroPropose")}
      submitLabel={t("save")}
      schema={savePostSchema}
      defaults={{
        id: values.id,
        version: values.version,
        kind: values.kind,
        ...text,
        imageFileIds: values.imageFileIds,
        pinnedUntil: values.pinnedUntil,
        action: actions[0],
      }}
      fields={[
        {
          name: "kind",
          label: t("kind"),
          kind: "select",
          required: true,
          options: POST_KINDS.map((k) => ({
            value: k,
            label: t(`kinds.${k}`),
            hint: t(`kindHints.${k}`),
          })),
        },
        ...order.flatMap((l, i) => [
          {
            name: `title${up(l)}`,
            label: t("titleIn", { language: t(`languages.${l}`) }),
            required: i === 0,
            hint: i === 0 ? t("otherLanguagesHint") : undefined,
          },
          {
            name: `body${up(l)}`,
            label: t("bodyIn", { language: t(`languages.${l}`) }),
            kind: "textarea" as const,
            required: i === 0,
          },
        ]),
        {
          name: "pinnedUntil",
          label: t("pinnedUntil"),
          kind: "date",
          hint: t("pinnedUntilHint"),
          when: (v) => v.kind === "important",
        },
        {
          name: "imageFileIds",
          label: t("image"),
          kind: "files",
          upload: { purpose: "news.images", accept: "image/*", camera: true, maxFiles: 1 },
        },
        {
          name: "action",
          label: t("action"),
          kind: "select",
          required: true,
          options: actions.map((a) => ({ value: a, label: t(`actions.${a}`) })),
        },
      ]}
      action={action}
      success={t("saved")}
      idempotent={!values.id}
      onDone={onDone}
    />
  );
}
