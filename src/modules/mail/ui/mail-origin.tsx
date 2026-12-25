import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

/** The conversation something was made from (M9 phase 5), for a reader of its mailbox. */
export function MailOrigin({ thread }: { thread: { threadId: string; subject: string } }) {
  const t = useTranslations("mail.thread");
  return (
    <Link
      href={`/mail/threads/${thread.threadId}`}
      className="inline-flex max-w-full items-center gap-1 text-primary hover:underline"
    >
      <Mail aria-hidden className="size-4 shrink-0" />
      <span className="sr-only">{t("fromEmail")}: </span>
      <span className="truncate">{thread.subject || t("noSubject")}</span>
    </Link>
  );
}
