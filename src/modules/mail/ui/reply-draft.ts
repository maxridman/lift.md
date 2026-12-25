import { forwardSubject, replyRecipients, replySubject } from "../engine/compose";
import type { ComposeDraft, MessageItem } from "./types";
import { picturesInText } from "./use-attachments";

export type ComposeKind = "reply" | "reply_all" | "forward";

/** What a message can be answered with: "Reply All" only when it would reach more people. */
export function replyKinds(m: MessageItem, ownAddress: string): ComposeKind[] {
  const one = replyRecipients(m, ownAddress, false);
  const all = replyRecipients(m, ownAddress, true);
  const more = all.to.length + all.cc.length > one.to.length;
  return more ? ["reply", "reply_all", "forward"] : ["reply", "forward"];
}

/** The compose form's start for an answer to, or a forward of, a message. */
export function draftFor(
  kind: ComposeKind,
  m: MessageItem,
  subject: string,
  ownAddress: string,
): ComposeDraft {
  const base = { kind, sourceMessageId: m.id };
  if (kind === "forward") {
    const pictures = picturesInText(m.bodyHtml, m.attachments);
    return {
      ...base,
      to: [],
      cc: [],
      subject: forwardSubject(subject),
      // Pictures shown inside the text travel by themselves (service/send.ts).
      forward: m.attachments
        .filter((a) => !pictures.includes(a) && a.state !== "blocked" && a.state !== "too_large")
        .map(({ id, filename, sizeBytes }) => ({ id, filename, sizeBytes })),
    };
  }
  return {
    ...base,
    ...replyRecipients(m, ownAddress, kind === "reply_all"),
    subject: replySubject(subject),
    forward: [],
  };
}
