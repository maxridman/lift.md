"use client";

import { useCallback, useState } from "react";

import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import type { Problem } from "@/platform/problem";
import { announceSaved, useProblem } from "@/ui";

export type MailAction<T = unknown> = (values: unknown) => Promise<ActionResult<T>>;

/** What a thrown action (network failure, server crash) is reported as. */
const UNREACHABLE: Problem = {
  type: "about:blank",
  title: "Request failed",
  status: 500,
  code: "internal",
  requestId: "",
};

/**
 * Runs mail actions with one busy flag. A failed action is reported as a toast;
 * a conflict (409, e.g. `stale_mailbox`) also refreshes the page, so the next
 * try sends the current version. `connectAndGo` follows Google's consent URL
 * and stays busy until the page unloads, so a second click cannot start a
 * second consent.
 */
export function useMailAction() {
  const router = useRouter();
  const report = useProblem();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (action: MailAction, values: unknown): Promise<boolean> => {
      setBusy(true);
      try {
        const r = await action(values);
        if (r.ok || r.problem.status === 409) router.refresh();
        if (r.ok) announceSaved();
        else report(r.problem);
        return r.ok;
      } catch {
        report(UNREACHABLE);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [router, report],
  );

  /** Resolves true when the browser is on its way to Google. */
  const connectAndGo = async (
    connect: MailAction<{ url: string }>,
    values: unknown,
  ): Promise<boolean> => {
    setBusy(true);
    try {
      const r = await connect(values);
      if (r.ok) {
        window.location.assign(r.data.url);
        return true;
      }
      report(r.problem);
    } catch {
      report(UNREACHABLE);
    }
    setBusy(false);
    return false;
  };

  return { busy, run, connectAndGo };
}
