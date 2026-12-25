"use client";

import { MessageSquarePlus, Send, Sparkles, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { usePathname } from "@/i18n/navigation";
import type { HelpGuideView } from "@/modules/help";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  callAction,
  IconButton,
  Skeleton,
  Switch,
  Textarea,
  useProblem,
  VoiceRecorder,
} from "@/ui";

import { MAX_QUESTION, MAX_VOICE_SECONDS } from "../engine/limits";
import { AssistantAnswer } from "./assistant-answer";
import { type AssistantActions, useConversation } from "./use-conversation";

/** Plenty for speech; a minute stays under the size the server takes. */
const VOICE_BITS_PER_SECOND = 32_000;
/** On a wide screen the window makes room instead of hiding under the panel. */
const ROOM = "xl:pe-96";
/** Wide enough for the panel to stand beside the window (Tailwind's sm). */
const BESIDE = "(min-width: 40rem)";

export interface AssistantPanelProps {
  actions: AssistantActions & {
    guide: (raw: unknown) => Promise<ActionResult<HelpGuideView>>;
  };
  /** Plays a guide on the real window ("Show Me"). */
  onShow: (guide: HelpGuideView) => void;
  onClose: () => void;
  /** The improvement request form for this window; missing without the right to send one. */
  suggestHref?: (path: string) => string;
}

/**
 * The CRM assistant beside the window (ADR-105 steps 2 to 4). Not modal: the
 * person works on while it is open, and it stays from page to page.
 */
export function AssistantPanel({ actions, onShow, onClose, suggestHref }: AssistantPanelProps) {
  const t = useTranslations("assistant");
  const path = usePathname();
  const report = useProblem();
  const talk = useConversation(actions, path);
  const [text, setText] = useState("");
  const [aloud, setAloud] = useState(false);
  /** Answers to play by themselves: asked for in this visit. */
  const [toPlay, setToPlay] = useState<readonly string[]>([]);
  const [recording, setRecording] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    input.current?.focus();
    document.body.classList.add(ROOM);
    return () => document.body.classList.remove(ROOM);
  }, []);
  const last = talk.items?.at(-1);
  const mark = last ? `${last.id}:${last.state}:${last.speech}` : "";
  useEffect(() => {
    if (mark) end.current?.scrollIntoView({ block: "nearest" });
  }, [mark]);

  const play = (id: string) => setToPlay((ids) => [...ids, id]);
  const send = async () => {
    const question = text.trim();
    if (!question || talk.busy || recording) return;
    const asked = await talk.ask(question, aloud);
    if (!asked) return;
    setText("");
    if (aloud) play(asked.id);
  };
  const sendRecording = async (file: File) => {
    const asked = await talk.askAloud(file, aloud);
    if (asked && aloud) play(asked.id);
  };
  const show = async (guideId: string) => {
    const result = await callAction(() => actions.guide({ guideId }));
    if (!result.ok) return report(result.problem);
    onClose();
    onShow(result.data);
  };

  return createPortal(
    <aside
      aria-label={t("title")}
      data-testid="assistant-panel"
      className="fixed inset-y-0 end-0 z-30 flex w-full flex-col border-s border-border bg-surface-raised shadow-overlay sm:w-96 xl:shadow-none"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <header className="flex h-topbar shrink-0 items-center gap-2 border-b border-border px-4">
        <Sparkles aria-hidden="true" className="size-4 text-primary" />
        <h2 className="flex-1 text-card-title text-text">{t("title")}</h2>
        <IconButton label={t("newConversation")} disabled={talk.busy} onClick={talk.startNew}>
          <MessageSquarePlus />
        </IconButton>
        <IconButton label={t("close")} onClick={onClose}>
          <X />
        </IconButton>
      </header>

      <div
        role="log"
        aria-label={t("conversation")}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
      >
        {talk.items === null ? <Skeleton rows={3} /> : null}
        {talk.items?.length === 0 ? (
          <div className="flex flex-col gap-2 text-body text-text-muted">
            <p>{t("intro")}</p>
            <p>{t("introLimits")}</p>
          </div>
        ) : null}
        <ol className="flex flex-col gap-4">
          {talk.items?.map((question) => (
            <AssistantAnswer
              key={question.id}
              question={question}
              tired={talk.tired.includes(question.id)}
              autoPlay={toPlay.includes(question.id)}
              suggestHref={suggestHref?.(path)}
              onLookAgain={() => {
                talk.lookAgain(question.id);
                input.current?.focus();
              }}
              onListen={() => {
                play(question.id);
                // The pressed button goes away; the keyboard stays in the panel.
                input.current?.focus();
                if (question.speech === "pending") talk.lookAgain(question.id);
                else void talk.listen(question.id);
              }}
              onLeave={() => {
                // On a phone the panel covers the window the link opens.
                if (!window.matchMedia(BESIDE).matches) onClose();
              }}
              onShow={(guideId) => void show(guideId)}
            />
          ))}
        </ol>
        <div ref={end} />
      </div>

      <form
        className="flex shrink-0 flex-col gap-3 border-t border-border p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <Textarea
          ref={input}
          rows={2}
          maxLength={MAX_QUESTION}
          value={text}
          aria-label={t("question")}
          placeholder={t("placeholder")}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void send();
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <VoiceRecorder
            size="sm"
            maxSeconds={MAX_VOICE_SECONDS}
            bitsPerSecond={VOICE_BITS_PER_SECOND}
            startLabel={t("speak")}
            stopLabel={t("sendVoice")}
            disabled={talk.busy}
            onRecording={setRecording}
            onFile={(file) => void sendRecording(file)}
          />
          <Button
            type="submit"
            size="sm"
            className="ms-auto"
            iconLeft={<Send />}
            disabled={talk.busy || recording || !text.trim()}
          >
            {t("send")}
          </Button>
        </div>
        <Switch label={t("aloud")} checked={aloud} onCheckedChange={setAloud} />
        <p className="text-secondary text-text-muted">{t("notice")}</p>
      </form>
    </aside>,
    document.body,
  );
}
