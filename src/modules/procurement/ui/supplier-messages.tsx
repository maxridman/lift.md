"use client";

import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  Drawer,
  Field,
  SchemaFormDrawer,
  Select,
  Spinner,
  Textarea,
  useToast,
} from "@/ui";

import { REQUEST_LANGUAGES, type RequestLanguage, requestText } from "../engine/request-text";
import type { AnswerDraft } from "../engine/supplier-answer";
import { readAnswerSchema } from "../schemas";
import type { SupplierAnswerView } from "../service/supplier-answer";
import type { LiftKind } from "./part-search";
import type { QuoteItem } from "./quote-draft";
import { useJob } from "./use-job";
import { trimZeros } from "./view";

/** The message that asks suppliers for a quote (ADR-109): written here, sent by the person. */
export function SupplierRequest({
  items,
  lift,
  safety,
  onOpenChange,
}: {
  items: readonly QuoteItem[];
  lift: LiftKind;
  /** The request has a safety part. */
  safety: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("procurement.supplierRequest");
  const toast = useToast();
  const textIn = (language: RequestLanguage) =>
    requestText(
      { items: items.map((i) => ({ ...i, quantity: trimZeros(i.quantity) })), ...lift, safety },
      language,
    );
  const [language, setLanguage] = useState<RequestLanguage>("en");
  const [text, setText] = useState(() => textIn("en"));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.add({ tone: "success", title: t("copied") });
    } catch {
      // Outside a secure context there is no clipboard.
      toast.add({ tone: "danger", title: t("copyFailed") });
    }
  };
  return (
    <Drawer
      open
      onOpenChange={onOpenChange}
      title={t("title")}
      description={t("intro")}
      footer={
        <Button
          data-guide="supplier-request.copy"
          iconLeft={<Copy />}
          disabled={!text.trim()}
          onClick={() => void copy()}
        >
          {t("copy")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t("language")} hint={t("languageHint")} guideId="supplier-request.language">
          {(control) => (
            <Select
              {...control}
              value={language}
              onChange={(v) => {
                const next = REQUEST_LANGUAGES.find((l) => l === v);
                if (!next || next === language) return;
                setLanguage(next);
                setText(textIn(next));
              }}
              options={REQUEST_LANGUAGES.map((l) => ({ value: l, label: t(`languages.${l}`) }))}
            />
          )}
        </Field>
        <Field label={t("text")} hint={t("textHint")}>
          {(control) => (
            <Textarea
              {...control}
              rows={20}
              lang={language}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Drawer>
  );
}

/** Where a supplier's answer is pasted (ADR-109). */
export function SupplierAnswerForm({
  requestId,
  action,
  onStarted,
  onOpenChange,
}: {
  requestId: string;
  action: (values: unknown) => Promise<ActionResult<SupplierAnswerView>>;
  onStarted: (answer: SupplierAnswerView) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("procurement.supplierAnswer");
  return (
    <SchemaFormDrawer
      open
      onOpenChange={onOpenChange}
      formId="supplier-answer"
      title={t("title")}
      intro={t("intro")}
      submitLabel={t("read")}
      schema={readAnswerSchema}
      defaults={{ requestId, answer: "" }}
      fields={[
        { name: "answer", label: t("answer"), hint: t("hint"), kind: "textarea", required: true },
      ]}
      action={action}
      onDone={onStarted}
      success={t("started")}
    />
  );
}

/** Waits for the reading, then hands the draft over to the quote form. */
export function SupplierAnswerReading({
  started,
  onRead,
  onRetry,
  onOpenChange,
}: {
  started: SupplierAnswerView;
  onRead: (draft: AnswerDraft) => void;
  onRetry: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("procurement.supplierAnswer");
  const { job, tired, lookAgain } = useJob(
    started,
    `/api/v1/procurement/supplier-answers/${started.id}`,
    (ended) => {
      if (ended.draft?.lines.length) onRead(ended.draft);
    },
  );
  const nothing = job.state === "done" && !job.draft?.lines.length;
  return (
    <Drawer open onOpenChange={onOpenChange} title={t("title")}>
      {job.state === "pending" && !tired ? (
        <div role="status" className="flex items-center gap-3 text-body text-text">
          <Spinner />
          <p>{t("reading")}</p>
        </div>
      ) : null}
      {job.state === "pending" && tired ? (
        <Alert
          tone="info"
          action={
            <Button size="sm" variant="secondary" onClick={lookAgain}>
              {t("lookAgain")}
            </Button>
          }
        >
          {t("slow")}
        </Alert>
      ) : null}
      {job.failure || nothing ? (
        <Alert
          tone="warning"
          title={job.failure ? t(`failures.${job.failure}`) : t("nothing")}
          action={
            <Button size="sm" variant="secondary" onClick={onRetry}>
              {t("again")}
            </Button>
          }
        />
      ) : null}
    </Drawer>
  );
}
