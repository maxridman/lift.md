"use client";

import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  announceSaved,
  Button,
  callAction,
  Checkbox,
  ConfirmDialog,
  Field,
  FileUploader,
  formatBytes,
  Input,
  SafeHtmlFrame,
  Textarea,
  UnsavedChangesGuard,
  useProblem,
  useToast,
} from "@/ui";

import { parseRecipients } from "../engine/compose";
import {
  MAX_BODY_CHARS,
  MAX_OUTGOING_BYTES,
  MAX_OUTGOING_FILES,
  MAX_RECIPIENTS,
} from "../engine/model";
import { senderText } from "../engine/mailbox-name";
import type { ComposeDraft, ComposeSender } from "./types";

export type SendAction = (values: unknown) => Promise<ActionResult<{ id: string }>>;

export const MAIL_FILES_ACCEPT =
  "application/pdf,image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime," +
  ".xlsx,.docx,.pptx";

type RecipientField = "to" | "cc" | "bcc";
const RECIPIENT_FIELDS: readonly RecipientField[] = ["to", "cc", "bcc"];

/**
 * Writing a message (ADR-065): a reply, a forward or a new one. The address's
 * signature is shown under the text and always goes along. The message is
 * queued and sent by the worker, so the form closes at once; what couldn't be
 * sent shows in the mailbox with "Send Again".
 */
export function ComposeForm({
  sender,
  draft,
  canAttach,
  send,
  onSent,
  onCancel,
}: {
  sender: ComposeSender;
  draft: ComposeDraft;
  canAttach: boolean;
  send: SendAction;
  onSent: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("mail.compose");
  const toast = useToast();
  const report = useProblem();
  const [fields, setFields] = useState({
    to: draft.to.join(", "),
    cc: draft.cc.join(", "),
    bcc: "",
  });
  const [copies, setCopies] = useState(draft.cc.length > 0);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState("");
  const [forward, setForward] = useState<ReadonlySet<string>>(
    () => new Set(draft.forward.map((f) => f.id)),
  );
  const [upload, setUpload] = useState({ fileIds: [] as string[], busy: false, failed: 0 });
  const [errors, setErrors] = useState<Partial<Record<RecipientField, string>>>({});
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /** The message's id, chosen here: sending again after a lost answer stays one message. */
  const id = useRef<string | null>(null);
  const first = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A reply starts in the text, anything else at the recipients.
    const target = draft.to.length > 0 ? "textarea" : "input";
    first.current?.querySelector<HTMLElement>(target)?.focus();
    first.current?.scrollIntoView?.({ block: "nearest" });
  }, [draft]);

  const dirty =
    body.trim() !== "" ||
    subject !== draft.subject ||
    fields.to !== draft.to.join(", ") ||
    fields.cc !== draft.cc.join(", ") ||
    fields.bcc !== "" ||
    upload.busy ||
    upload.fileIds.length > 0;

  const recipients = () => {
    const parsed = Object.fromEntries(
      RECIPIENT_FIELDS.map((f) => [f, parseRecipients(fields[f])]),
    ) as Record<RecipientField, ReturnType<typeof parseRecipients>>;
    const found: Partial<Record<RecipientField, string>> = {};
    for (const f of RECIPIENT_FIELDS) {
      const { invalid } = parsed[f];
      if (invalid.length > 0) found[f] = t("invalidAddress", { list: invalid.join(", ") });
    }
    const total = RECIPIENT_FIELDS.reduce((n, f) => n + parsed[f].addresses.length, 0);
    if (!found.to && parsed.to.addresses.length === 0) found.to = t("noRecipient");
    else if (!found.to && total > MAX_RECIPIENTS) found.to = t("tooMany", { max: MAX_RECIPIENTS });
    setErrors(found);
    if (Object.keys(found).length > 0) {
      if (found.cc || found.bcc) setCopies(true);
      return null;
    }
    return {
      to: parsed.to.addresses,
      cc: parsed.cc.addresses,
      bcc: parsed.bcc.addresses,
    };
  };

  const submit = async () => {
    const who = recipients();
    if (!who) return;
    setSending(true);
    id.current ??= crypto.randomUUID();
    const r = await callAction(() =>
      send({
        id: id.current,
        mailboxId: sender.mailboxId,
        kind: draft.kind,
        sourceMessageId: draft.sourceMessageId,
        ...who,
        subject,
        body,
        fileIds: upload.fileIds,
        forwardAttachmentIds: draft.forward.filter((f) => forward.has(f.id)).map((f) => f.id),
      }),
    );
    if (r.ok) {
      announceSaved();
      toast.add({ tone: "success", title: t("queued") });
      onSent();
      return;
    }
    setSending(false);
    report(r.problem);
  };

  const recipientField = (f: RecipientField) => (
    <Field
      key={f}
      guideId={f === "to" ? "mail.to" : undefined}
      label={t(f)}
      required={f === "to"}
      error={errors[f]}
    >
      <Input
        value={fields[f]}
        autoComplete="off"
        spellCheck={false}
        maxLength={20_000}
        placeholder={f === "to" ? t("toHint") : undefined}
        onChange={(e) => setFields((v) => ({ ...v, [f]: e.target.value }))}
      />
    </Field>
  );

  return (
    <form
      noValidate
      aria-label={t(`title.${draft.kind}`)}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <UnsavedChangesGuard when={dirty && !sending} />
      <p className="text-sm text-text-muted">{t("from", { address: senderText(sender) })}</p>
      <div ref={first} className="flex flex-col gap-4">
        {recipientField("to")}
        {copies ? (
          <>
            {recipientField("cc")}
            {recipientField("bcc")}
          </>
        ) : (
          <div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setCopies(true)}>
              {t("addCopies")}
            </Button>
          </div>
        )}
        <Field label={t("subject")}>
          <Input value={subject} maxLength={1000} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field label={t("body")} guideId="mail.body">
          <Textarea
            rows={8}
            value={body}
            maxLength={MAX_BODY_CHARS}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
      </div>

      {draft.forward.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label text-text">{t("forwardFiles")}</legend>
          {draft.forward.map((f) => (
            <Checkbox
              key={f.id}
              checked={forward.has(f.id)}
              label={`${f.filename} (${formatBytes(f.sizeBytes)})`}
              onCheckedChange={(on) =>
                setForward((all) =>
                  on ? new Set(all).add(f.id) : new Set([...all].filter((x) => x !== f.id)),
                )
              }
            />
          ))}
        </fieldset>
      ) : null}

      {canAttach ? (
        <FileUploader
          purpose="mail.attachments"
          accept={MAIL_FILES_ACCEPT}
          maxFiles={MAX_OUTGOING_FILES}
          droppable
          label={t("attach")}
          hint={t("attachHint", { size: formatBytes(MAX_OUTGOING_BYTES) })}
          onChange={setUpload}
        />
      ) : null}

      {sender.signatureHtml ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-label text-text">{t("signature")}</span>
          <SafeHtmlFrame html={sender.signatureHtml} title={t("signature")} showImages />
        </div>
      ) : (
        <p className="text-sm text-text-muted">{t("noSignature")}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          data-guide="mail.send"
          type="submit"
          iconLeft={<Send />}
          loading={sending}
          disabled={upload.busy || upload.failed > 0}
        >
          {t("send")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={sending}
          onClick={() => (dirty ? setLeaving(true) : onCancel())}
        >
          {t("cancel")}
        </Button>
        {upload.busy ? <span className="text-sm text-text-muted">{t("uploading")}</span> : null}
        {upload.failed > 0 ? (
          <span role="alert" className="text-sm text-danger">
            {t("uploadFailed")}
          </span>
        ) : null}
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t("discardTitle")}
        description={t("discardBody")}
        confirmLabel={t("discard")}
        tone="danger"
        onConfirm={onCancel}
      />
    </form>
  );
}
