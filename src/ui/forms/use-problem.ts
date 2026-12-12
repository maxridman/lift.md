"use client";

import { useTranslations } from "next-intl";
import type { UseFormSetError, FieldValues, Path } from "react-hook-form";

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
  return function report<T extends FieldValues>(problem: Problem, setError?: UseFormSetError<T>) {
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
  };
}
