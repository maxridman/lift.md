"use client";

import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import type { Problem } from "@/platform/problem";
import { callAction, useProblem } from "@/ui";

import type { QuestionView } from "../service/ask";

/** The panel's server actions, passed in by the app. */
export interface AssistantActions {
  ask: (raw: unknown) => Promise<ActionResult<QuestionView>>;
  load: (raw: unknown) => Promise<ActionResult<QuestionView[]>>;
  speak: (raw: unknown) => Promise<ActionResult<QuestionView>>;
}

/** The panel looks for the answer often at first, then less often, then stops. */
const FIRST_LOOK_MS = 500;
const SLOWEST_LOOK_MS = 2_000;
const GIVE_UP_MS = 90_000;

export const waits = (q: QuestionView) => q.state === "pending" || q.speech === "pending";

const failed = (code: string): Problem => ({
  type: "about:blank",
  title: code,
  status: 0,
  code,
  requestId: "",
});

async function callApi(url: string, init?: RequestInit): Promise<ActionResult<QuestionView>> {
  try {
    const response = await fetch(url, { credentials: "same-origin", ...init });
    const body: unknown = await response.json();
    return response.ok
      ? { ok: true, data: body as QuestionView }
      : { ok: false, problem: body as Problem };
  } catch {
    return { ok: false, problem: failed("network") };
  }
}

/** One conversation with the assistant: its questions, the asking and the waiting for answers. */
export function useConversation(actions: AssistantActions, path: string) {
  const locale = useLocale();
  const report = useProblem();
  const [items, setItems] = useState<QuestionView[] | null>(null);
  const [conversationId, setConversationId] = useState<string>(() => crypto.randomUUID());
  const [sending, setSending] = useState(false);
  /** The question the panel stopped waiting for. */
  const [tired, setTired] = useState<string | null>(null);
  const put = (view: QuestionView) =>
    setItems((list) => {
      const known = list ?? [];
      return known.some((q) => q.id === view.id)
        ? known.map((q) => (q.id === view.id ? view : q))
        : [...known, view];
    });

  const { load } = actions;
  const loading = useRef(false);
  useEffect(() => {
    if (loading.current) return;
    loading.current = true;
    void callAction(() => load({})).then((result) => {
      const found = result.ok ? result.data : [];
      // Something may have been asked meanwhile.
      setItems((list) => [...found, ...(list ?? [])]);
      const last = found.at(-1);
      if (last) setConversationId(last.conversationId);
    });
  }, [load]);

  const waiting = items?.find((q) => waits(q) && q.id !== tired)?.id;
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let timer: number;
    const since = Date.now();
    const look = async (delay: number) => {
      const result = await callApi(`/api/v1/assistant/questions/${waiting}?locale=${locale}`);
      if (stopped) return;
      if (result.ok) put(result.data);
      if (result.ok && !waits(result.data)) return;
      if (Date.now() - since > GIVE_UP_MS) return setTired(waiting);
      const next = Math.min(delay * 1.3, SLOWEST_LOOK_MS);
      timer = window.setTimeout(() => void look(next), next);
    };
    timer = window.setTimeout(() => void look(FIRST_LOOK_MS), FIRST_LOOK_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [waiting, locale]);

  const send = async (call: () => Promise<ActionResult<QuestionView>>) => {
    setSending(true);
    const result = await call();
    setSending(false);
    if (result.ok) put(result.data);
    else report(result.problem);
    return result.ok ? result.data : null;
  };

  return {
    items,
    busy: sending || Boolean(items?.some((q) => q.state === "pending" && q.id !== tired)),
    tired,
    lookAgain: () => setTired(null),
    startNew: () => {
      setItems([]);
      setConversationId(crypto.randomUUID());
    },
    ask: (text: string, speak: boolean) =>
      send(() => callAction(() => actions.ask({ conversationId, path, text, speak }))),
    askAloud: (recording: Blob, speak: boolean) => {
      const query = new URLSearchParams({ conversationId, path, locale, speak: String(speak) });
      return send(() =>
        callApi(`/api/v1/assistant/voice?${query.toString()}`, {
          method: "POST",
          headers: { "Content-Type": recording.type },
          body: recording,
        }),
      );
    },
    listen: (id: string) => send(() => callAction(() => actions.speak({ id }))),
  };
}
