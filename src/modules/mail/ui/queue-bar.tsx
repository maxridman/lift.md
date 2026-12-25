"use client";

import { CircleCheck, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button, Select, StatusBadge } from "@/ui";

import type { ThreadQueue } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";

/** The Select needs a value for "nobody"; it is sent as null. */
const NOBODY = "nobody";

export interface QueueActions {
  assign: MailAction;
  close: MailAction;
}

/**
 * Where a conversation of a shared inbox stands (M9 phase 5): its status, who
 * has it, and Close or Reopen. Those who only read see the same without the
 * controls.
 */
export function QueueBar({
  threadId,
  queue,
  canWork,
  actions,
}: {
  threadId: string;
  queue: ThreadQueue;
  canWork: boolean;
  actions: QueueActions;
}) {
  const t = useTranslations("mail.thread");
  const { busy, run } = useMailAction();
  const closed = queue.status === "done";
  const at = { threadId, version: queue.version };
  const assignee = queue.assignee;
  // Someone who left the inbox list (deactivated) still shows as who has it.
  const people =
    assignee && !queue.members.some((m) => m.value === assignee.value)
      ? [...queue.members, assignee]
      : queue.members;

  return (
    <div role="group" aria-label={t("queue")} className="flex flex-wrap items-center gap-2 px-1">
      <StatusBadge domain="mailThread" status={queue.status} />
      {canWork && !closed ? (
        <Select
          size="sm"
          className="w-56 max-w-full"
          aria-label={t("assignee")}
          value={assignee?.value ?? NOBODY}
          options={[{ value: NOBODY, label: t("unassigned") }, ...people]}
          disabled={busy}
          onChange={(value) => {
            if (!value || value === (assignee?.value ?? NOBODY)) return;
            void run(actions.assign, { ...at, assigneeId: value === NOBODY ? null : value });
          }}
        />
      ) : (
        <span className="text-sm text-text-muted">{assignee?.label ?? t("unassigned")}</span>
      )}
      {canWork ? (
        <Button
          size="sm"
          variant="secondary"
          iconLeft={closed ? <RotateCcw /> : <CircleCheck />}
          disabled={busy}
          onClick={() => void run(actions.close, { ...at, closed: !closed })}
        >
          {closed ? t("reopen") : t("close")}
        </Button>
      ) : null}
    </div>
  );
}
