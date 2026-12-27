"use client";

import { Copy, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Alert,
  Button,
  buttonVariants,
  DateText,
  Dialog,
  Field,
  IconButton,
  Input,
  Select,
  useToast,
} from "@/ui";

import { LINK_DAYS_DEFAULT, PASSWORD_MAX, PASSWORD_MIN } from "../engine/link";
import { LINKS_HREF } from "./folder-tree";
import { newLinkPassword } from "./link-password";
import type { FilesAction } from "./types";
import { useFilesAction } from "./use-files-action";

/** What a link is made for. */
export interface LinkSubject {
  kind: "file" | "folder";
  id: string;
  name: string;
}

export interface CreatedLink {
  token: string;
  expiresAt: Date | string;
}

const DAYS = [1, 3, LINK_DAYS_DEFAULT, 14, 30, 90] as const;

/**
 * Makes an external link (ADR-111): for whom, a password and a date. Then
 * shows the address and the password, once.
 */
export function LinkDialog({
  subject,
  create,
  onClose,
}: {
  subject: LinkSubject;
  create: FilesAction<CreatedLink>;
  onClose: () => void;
}) {
  const t = useTranslations("files.links");
  const locale = useLocale();
  const { busy, run } = useFilesAction();
  const [recipient, setRecipient] = useState("");
  const [password, setPassword] = useState(newLinkPassword);
  const [days, setDays] = useState(String(LINK_DAYS_DEFAULT));
  const [checked, setChecked] = useState(false);
  const [made, setMade] = useState<{ url: string; expiresAt: string } | null>(null);

  const noRecipient = recipient.trim() === "";
  const shortPassword = password.trim().length < PASSWORD_MIN;
  const submit = () => {
    setChecked(true);
    if (noRecipient || shortPassword) return;
    void run(
      create,
      {
        kind: subject.kind,
        id: subject.id,
        recipient: recipient.trim(),
        password: password.trim(),
        days: Number(days),
      },
      (link) =>
        setMade({
          url: `${window.location.origin}/${locale}/s/${link.token}`,
          expiresAt: new Date(link.expiresAt).toISOString(),
        }),
    );
  };

  if (made) {
    return (
      <Dialog
        open
        keepOnOutsideClick
        onOpenChange={(open) => !open && onClose()}
        title={t("ready")}
        footer={
          <>
            <Link href={LINKS_HREF} className={buttonVariants({ variant: "secondary" })}>
              {t("title")}
            </Link>
            <Button onClick={onClose}>{t("done")}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-field">
          <Alert tone="warning" title={t("once")}>
            {t("onceHint")}
          </Alert>
          <CopyField label={t("address")} value={made.url} />
          <CopyField label={t("password")} value={password.trim()} />
          <p className="text-body text-text-muted">
            {t("until")} <DateText value={made.expiresAt} format="datetime" />
          </p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      // Not while it is being made: the address is in that answer only.
      onBeforeClose={() => !busy}
      onOpenChange={(open) => !open && onClose()}
      title={t("make", { name: subject.name })}
      description={t(subject.kind === "folder" ? "folderHint" : "fileHint")}
      footer={
        <Button type="submit" form="files-link" loading={busy}>
          {t("create")}
        </Button>
      }
    >
      <form
        id="files-link"
        noValidate
        className="flex flex-col gap-field"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field
          label={t("recipient")}
          hint={t("recipientHint")}
          error={checked && noRecipient ? t("recipientMissing") : undefined}
          required
        >
          {(control) => (
            <Input
              {...control}
              value={recipient}
              maxLength={200}
              onChange={(event) => setRecipient(event.target.value)}
            />
          )}
        </Field>
        <Field
          label={t("password")}
          hint={t("passwordHint", { min: PASSWORD_MIN })}
          error={checked && shortPassword ? t("passwordShort", { min: PASSWORD_MIN }) : undefined}
          required
        >
          {(control) => (
            <span className="flex gap-2">
              <Input
                {...control}
                className="flex-1"
                value={password}
                maxLength={PASSWORD_MAX}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setPassword(event.target.value)}
              />
              <IconButton
                label={t("newPassword")}
                variant="secondary"
                onClick={() => setPassword(newLinkPassword())}
              >
                <RefreshCw />
              </IconButton>
            </span>
          )}
        </Field>
        <Field label={t("days")} required>
          {({ id, "aria-describedby": describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              options={DAYS.map((d) => ({ value: String(d), label: t("dayCount", { count: d }) }))}
              value={days}
              onChange={(v) => v && setDays(v)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const t = useTranslations("files.links");
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.add({ tone: "success", title: t("copied", { what: label }) });
    } catch {
      // Outside a secure context there is no clipboard: the field can be selected by hand.
      toast.add({ tone: "warning", title: t("copyFailed") });
    }
  };
  return (
    <Field label={label}>
      {(control) => (
        <span className="flex gap-2">
          <Input
            {...control}
            className="flex-1"
            readOnly
            value={value}
            onFocus={(event) => event.target.select()}
          />
          <Button
            variant="secondary"
            iconLeft={<Copy />}
            aria-label={t("copyWhat", { what: label })}
            onClick={() => void copy()}
          >
            {t("copy")}
          </Button>
        </span>
      )}
    </Field>
  );
}
