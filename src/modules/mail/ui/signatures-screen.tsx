"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  callAction,
  Card,
  Dialog,
  EmptyState,
  Field,
  PageHeader,
  SafeHtmlFrame,
  Textarea,
  useProblem,
  useToast,
} from "@/ui";

import { MAX_SIGNATURE_BYTES } from "../engine/model";
import { type MailAction, useMailAction } from "./use-mail-action";

export interface SignatureItem {
  /** null is the company signature. */
  address: string | null;
  /** What {name}, {email} and {phone} become; for the company one, a sample. */
  name: string;
  email: string;
  phone: string | null;
  kind: "company" | "personal" | "shared";
  /** The signature's own source; null when the address uses the company one. */
  own: string | null;
  html: string | null;
}

type Preview = (values: unknown) => Promise<ActionResult<{ html: string | null }>>;

/**
 * Signatures (Administration, `mail.signature.manage`; Max 2026-12-13): the
 * company signature for everyone, and an own one for any person's address or
 * shared inbox. It goes under every message sent from that address.
 */
export function SignaturesScreen({
  items,
  save,
  preview,
}: {
  /** The company signature first, then the addresses. */
  items: SignatureItem[];
  save: MailAction;
  preview: Preview;
}) {
  const t = useTranslations("mail.signatures");
  const tn = useTranslations("nav");
  const [editing, setEditing] = useState<SignatureItem | null>(null);
  const [company, ...addresses] = items;

  const row = (i: SignatureItem) => (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{i.address === null ? t("company") : i.name}</span>
          <span className="text-sm text-text-muted">{i.address ?? t("companyHint")}</span>
        </span>
        <span className="flex items-center gap-2">
          {i.kind === "shared" ? <Badge>{t("shared")}</Badge> : null}
          {i.address !== null ? (
            <Badge tone={i.own === null ? "neutral" : "info"}>
              {i.own === null ? t("usesCompany") : t("usesOwn")}
            </Badge>
          ) : null}
          <Button
            data-guide="signatures.edit"
            size="sm"
            variant="secondary"
            iconLeft={<Pencil />}
            aria-label={t("editFor", { name: i.address ?? t("company") })}
            onClick={() => setEditing(i)}
          >
            {t("edit")}
          </Button>
        </span>
      </div>
      {i.html && (i.address === null || i.own !== null) ? (
        <SafeHtmlFrame html={i.html} title={t("previewOf", { name: i.name })} showImages />
      ) : null}
    </div>
  );

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
      />
      <div className="flex flex-col gap-section">
        {company ? <Card>{row(company)}</Card> : null}
        <Card title={t("addresses")}>
          {addresses.length === 0 ? (
            <EmptyState title={t("empty")} />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {addresses.map((i) => (
                <li key={i.address} className="py-3">
                  {row(i)}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {editing ? (
        <SignatureDialog
          item={editing}
          save={save}
          preview={preview}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}

function SignatureDialog({
  item,
  save,
  preview,
  onClose,
}: {
  item: SignatureItem;
  save: MailAction;
  preview: Preview;
  onClose: () => void;
}) {
  const t = useTranslations("mail.signatures");
  const tu = useTranslations("ui");
  const toast = useToast();
  const report = useProblem();
  const { busy, run } = useMailAction();
  const [body, setBody] = useState(item.own ?? "");
  const [shown, setShown] = useState<{ html: string | null } | null>(null);
  const [checking, setChecking] = useState(false);

  const look = async () => {
    setChecking(true);
    const r = await callAction(() =>
      preview({ body, name: item.name, email: item.email, phone: item.phone }),
    );
    setChecking(false);
    if (r.ok) setShown(r.data);
    else report(r.problem);
  };
  const submit = async () => {
    if (!(await run(save, { address: item.address, body }))) return;
    toast.add({ tone: "success", title: t("saved") });
    onClose();
  };

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t("editFor", { name: item.address ?? t("company") })}
      description={item.address === null ? t("companyHint") : t("addressHint")}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {tu("cancel")}
          </Button>
          <Button data-guide="signatures.save" loading={busy} onClick={() => void submit()}>
            {tu("save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field
          label={t("body")}
          hint={t("bodyHint", { name: "{name}", email: "{email}", phone: "{phone}" })}
        >
          <Textarea
            data-guide="signatures.text"
            rows={8}
            value={body}
            maxLength={MAX_SIGNATURE_BYTES}
            onChange={(e) => {
              setBody(e.target.value);
              setShown(null);
            }}
          />
        </Field>
        <div>
          <Button
            data-guide="signatures.preview"
            type="button"
            size="sm"
            variant="secondary"
            loading={checking}
            onClick={() => void look()}
          >
            {t("preview")}
          </Button>
        </div>
        {shown ? (
          shown.html ? (
            <SafeHtmlFrame html={shown.html} title={t("preview")} showImages />
          ) : (
            <p className="text-sm text-text-muted">{t("nothing")}</p>
          )
        ) : null}
      </div>
    </Dialog>
  );
}
