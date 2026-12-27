"use client";

import { useCallback, useState } from "react";

import { useRouter } from "@/i18n/navigation";
import type { Problem } from "@/platform/problem";
import { announceSaved, useProblem } from "@/ui";

import type { FilesAction } from "./types";

const UNREACHABLE: Problem = {
  type: "about:blank",
  title: "Request failed",
  status: 500,
  code: "internal",
  requestId: "",
};

/** Runs Files actions with one busy flag; a failure is a toast, success refreshes the page. */
export function useFilesAction() {
  const router = useRouter();
  const report = useProblem();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async <T>(
      action: FilesAction<T>,
      values: unknown,
      /** Given what the action answered, when it succeeded. */
      onDone?: (data: T) => void,
    ): Promise<boolean> => {
      setBusy(true);
      try {
        const r = await action(values);
        // 404 and 409: someone else changed it, so what is shown is old.
        if (r.ok || r.problem.status === 404 || r.problem.status === 409) router.refresh();
        if (r.ok) {
          announceSaved();
          onDone?.(r.data);
        } else report(r.problem);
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

  return { busy, run };
}
