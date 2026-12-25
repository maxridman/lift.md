"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import { callAction, useProblem } from "@/ui";

import { cidAttribute } from "../engine/compose";
import type { AttachmentActions, AttachmentItem, AttachmentState } from "./types";

type Statuses = Record<string, AttachmentState>;

export const attachmentHref = (id: string, view = false) =>
  `/api/v1/mail/attachments/${id}${view ? "?view=1" : ""}`;

const FIRST_WAIT_MS = 700;
const LONGEST_WAIT_MS = 3_000;
/** Fetching from Gmail and the malware scan normally take a few seconds. */
const GIVE_UP_MS = 60_000;

/** "remote" too: once asked for, a file is still on its way from Gmail. */
const settled = (ids: readonly string[], s: Statuses) =>
  ids.every((id) => s[id] !== "pending" && s[id] !== "remote");
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks for attachments and waits until each is ready or never will be. The
 * answer still says "pending" for the ones that took too long; null when
 * `cancelled` turned true meanwhile.
 */
export async function awaitAttachments(
  actions: Pick<AttachmentActions, "request" | "statuses">,
  attachmentIds: string[],
  cancelled: () => boolean,
): Promise<ActionResult<Statuses> | null> {
  let answer = await callAction(() => actions.request({ attachmentIds }));
  let delay = FIRST_WAIT_MS;
  for (let waited = 0; answer.ok && !settled(attachmentIds, answer.data); waited += delay) {
    if (waited >= GIVE_UP_MS) break;
    await wait(delay);
    if (cancelled()) return null;
    answer = await callAction(() => actions.statuses({ attachmentIds }));
    delay = Math.min(delay * 1.4, LONGEST_WAIT_MS);
  }
  return cancelled() ? null : answer;
}

/** Fetches attachments on demand, one busy mark per file. */
export function useAttachments(actions: AttachmentActions) {
  const report = useProblem();
  const [statuses, setStatuses] = useState<Statuses>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  /** The file's state once known; null when it failed (already reported) or the page closed. */
  const fetchOne = useCallback(
    async (id: string): Promise<AttachmentState | null> => {
      setBusy((b) => new Set(b).add(id));
      const answer = await awaitAttachments(actions, [id], () => gone.current);
      if (!answer) return null;
      setBusy((b) => new Set([...b].filter((x) => x !== id)));
      if (!answer.ok) {
        report(answer.problem);
        return null;
      }
      setStatuses((s) => ({ ...s, ...answer.data }));
      return answer.data[id] ?? null;
    },
    [actions, report],
  );

  return { statuses, busy, fetchOne };
}

/** Pictures inside a message that load by themselves: few and small, like a logo or a screenshot. */
const MAX_INLINE = 10;
const MAX_INLINE_BYTES = 5 * 1024 * 1024;

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("unreadable picture"));
    reader.readAsDataURL(blob);
  });

/** The pictures shown in the message's text; the rest is listed as files. */
export function picturesInText(
  html: string | null,
  attachments: readonly AttachmentItem[],
): AttachmentItem[] {
  return attachments
    .filter(
      (a) =>
        a.inline &&
        a.contentId !== null &&
        a.sizeBytes <= MAX_INLINE_BYTES &&
        (a.state === "remote" || a.state === "stored") &&
        html?.includes(cidAttribute(a.contentId)),
    )
    .slice(0, MAX_INLINE);
}

/**
 * The message's HTML with its own pictures (`cid:`) in place. They are part
 * of the message, so showing them tells the sender nothing. The sandboxed
 * frame loads nothing from the network: each picture goes in as a data URL.
 * One that can't be loaded simply stays out.
 */
export function useInlineImages(
  html: string | null,
  attachments: readonly AttachmentItem[],
  actions: Pick<AttachmentActions, "request" | "statuses">,
): string | null {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const shown = picturesInText(html, attachments);
  const key = shown.map((a) => a.id).join(",");
  // A page refresh brings new action objects; only other pictures need loading.
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const ids = key.split(",");
    void (async () => {
      const answer = await awaitAttachments(latest.current, ids, () => cancelled);
      if (!answer?.ok) return;
      const ready = ids.filter((id) => answer.data[id] === "ready");
      const loaded = await Promise.all(
        ready.map(async (id) => {
          try {
            const response = await fetch(attachmentHref(id));
            const blob = await response.blob();
            if (!response.ok || !blob.type.startsWith("image/")) return [];
            return [[id, await readAsDataUrl(blob)] as const];
          } catch {
            return [];
          }
        }),
      );
      if (!cancelled) setUrls(Object.fromEntries(loaded.flat()));
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (html === null) return null;
  return shown.reduce((out, a) => {
    const url = urls[a.id];
    return url && a.contentId ? out.replaceAll(cidAttribute(a.contentId), ` src="${url}"`) : out;
  }, html);
}
