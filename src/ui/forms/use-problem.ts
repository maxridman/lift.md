"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import type { UseFormSetError, FieldValues, Path } from "react-hook-form";

import type { ActionResult } from "@/platform/action";
import type { Problem } from "@/platform/problem";
import { useToast } from "../primitives/toast";
import { encodeMessage } from "./zod-messages";

/**
 * Shows a failed action: field errors on the form when the problem names
 * fields, otherwise a toast with the translated problem code (`problems.<code>`).
 */
export function useProblem() {
  const t = useTranslations("problems");
  const toast = useToast();
  return useCallback(
    function report<T extends FieldValues>(problem: Problem, setError?: UseFormSetError<T>) {
      let placed = false;
      if (setError) {
        for (const e of problem.errors ?? []) {
          const key = t.has(e.code) ? `problems.${e.code}` : "errors.invalid";
          setError(e.path as Path<T>, { message: encodeMessage({ key }) });
          placed = true;
        }
      }
      if (!placed) {
        toast.add({
          tone: "danger",
          title: t.has(problem.code) ? t(problem.code) : t("internal"),
          description: problem.status >= 500 ? problem.requestId : undefined,
        });
      }
    },
    [t, toast],
  );
}

/**
 * Calls a server action and turns a throw into a problem, so a form never
 * fails silently. Actions return problems themselves (platform/action); a
 * throw only comes from the transport: the page is older than the running
 * deployment (Next.js no longer knows the action id) or the network failed.
 */
export async function callAction<T>(
  call: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    return await call();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const stale = /server action/i.test(message) && /not found|failed to find/i.test(message);
    const code = stale ? "stale_page" : "network";
    return {
      ok: false,
      problem: { type: "about:blank", title: code, status: 0, code, requestId: "" },
    };
  }
}
