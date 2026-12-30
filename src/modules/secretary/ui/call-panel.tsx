"use client";

import { Ear, Mic, MicOff, Phone, PhoneOff, Volume2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Link } from "@/i18n/navigation";
import { Alert, Avatar, Button, cn, IconButton, useProblem } from "@/ui";

import type { CallView } from "../service/calls";
import { type CallActions, CallLine, type CallState, NEW_CALL, type Spoken } from "./call-line";
import type { Side } from "./call-sound";

/** On a wide screen the window makes room instead of hiding under the panel. */
const ROOM = "xl:pe-96";
/** Wide enough for the panel to stand beside the window (Tailwind's sm). */
const BESIDE = "(min-width: 40rem)";

const PAGES = {
  client: "/register/clients",
  elevator: "/register/elevators",
  project: "/projects",
  thread: "/mail/threads",
} as const satisfies Record<CallView["links"][number]["kind"], string>;

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export interface CallPanelProps {
  actions: CallActions;
  onClose: () => void;
}

/**
 * A call to the voice secretary (ADR-123). Opening it calls her; closing it
 * hangs up. Not modal: the person can open the records she names while talking.
 */
export function CallPanel({ actions, onClose }: CallPanelProps) {
  const t = useTranslations("secretary.call");
  const { state, again, hangUp, mute, switchTo } = useCall(actions);
  const seconds = useSeconds(state.phase === "talking");
  const { call, phase, trouble } = state;
  const name = call?.secretary ?? t("title");
  const over = phase === "ended";
  const timed = over || phase === "talking";
  const end = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const count = state.said.length;

  useEffect(() => {
    document.body.classList.add(ROOM);
    return () => document.body.classList.remove(ROOM);
  }, []);
  // The keyboard stays on the button that hangs up, and then calls again.
  useEffect(() => primary.current?.focus(), [over]);
  useEffect(() => {
    if (count > 0) end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);

  const [small, setSmall] = useState(false);
  const leave = () => {
    // On a phone the panel covers the record: it folds into a bar, and the call goes on.
    if (!window.matchMedia(BESIDE).matches) setSmall(true);
  };

  const status = over
    ? t("ended")
    : phase === "talking"
      ? t(state.speaking ? "speaking" : "listening")
      : t(phase);
  if (small) {
    return createPortal(
      <button
        type="button"
        data-testid="call-bar"
        className="fixed inset-x-4 bottom-20 z-30 flex items-center gap-3 rounded-lg border border-border bg-surface-raised px-4 py-3 text-start shadow-overlay"
        onClick={() => setSmall(false)}
      >
        <Phone aria-hidden="true" className="size-4 text-primary" />
        <span className="flex-1 text-body text-text">{t("back", { name })}</span>
        <span className="text-body text-text-muted numeric">
          {timed && !over ? clock(seconds) : status}
        </span>
      </button>,
      document.body,
    );
  }
  return createPortal(
    <aside
      aria-label={t("title")}
      data-testid="call-panel"
      className="fixed inset-y-0 end-0 z-30 flex w-full flex-col border-s border-border bg-surface-raised shadow-overlay sm:w-96 xl:shadow-none"
    >
      <header className="flex h-topbar shrink-0 items-center gap-2 border-b border-border px-4">
        <Phone aria-hidden="true" className="size-4 text-primary" />
        <h2 className="flex-1 text-card-title text-text">{t("title")}</h2>
        <IconButton label={t(over ? "close" : "hangUpAndClose")} onClick={onClose}>
          <X />
        </IconButton>
      </header>

      <div className="flex shrink-0 flex-col items-center gap-2 px-4 py-6 text-center">
        <span
          className={cn(
            "rounded-full",
            state.speaking && "ring-4 ring-primary/30 motion-safe:animate-pulse",
          )}
        >
          <Avatar name={name} size="xl" />
        </span>
        <p className="text-section-title text-text">{name}</p>
        <p role="status" className="text-body text-text-muted" data-testid="call-status">
          {status}
        </p>
        <p className="text-body text-text-muted numeric" aria-hidden={seconds === 0}>
          {seconds > 0 && timed ? clock(seconds) : "\u00a0"}
        </p>
      </div>

      <div
        role="log"
        // She says it aloud; a screen reader repeating it would talk over her.
        aria-live="off"
        aria-label={t("transcript")}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-4"
      >
        {trouble ? <Alert tone="warning" title={t(`trouble.${trouble}`)} className="mb-4" /> : null}
        {count === 0 && !trouble ? <p className="text-body text-text-muted">{t("intro")}</p> : null}
        <ol className="flex flex-col gap-3">
          {state.said.map((said) => (
            <Line key={said.key} said={said} name={name} />
          ))}
        </ol>
        <div ref={end} />
      </div>

      {call && call.links.length > 0 ? (
        <section className="max-h-40 shrink-0 overflow-y-auto border-t border-border px-4 py-3">
          <h3 className="text-label font-medium text-text">{t("records")}</h3>
          <ul className="mt-1 flex flex-col">
            {call.links.map((link) => (
              <li key={`${link.kind}:${link.id}`}>
                <Link
                  href={`${PAGES[link.kind]}/${link.id}`}
                  onClick={leave}
                  className="block py-2 text-body text-primary underline underline-offset-2"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="flex shrink-0 flex-col gap-3 border-t border-border p-4">
        {over ? (
          <Button ref={primary} iconLeft={<Phone />} onClick={again}>
            {t("again")}
          </Button>
        ) : (
          <div className="flex flex-wrap gap-2">
            {state.side ? (
              <Button
                variant="secondary"
                className="w-full"
                disabled={phase !== "talking" || state.switching}
                iconLeft={state.side === "speaker" ? <Ear /> : <Volume2 />}
                onClick={() => switchTo(state.side === "speaker" ? "earpiece" : "speaker")}
              >
                {t(state.side === "speaker" ? "toEarpiece" : "toSpeaker")}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              className="flex-1"
              aria-pressed={state.muted}
              disabled={phase !== "talking" || state.switching}
              iconLeft={state.muted ? <MicOff /> : <Mic />}
              onClick={() => mute(!state.muted)}
            >
              {t(state.muted ? "unmute" : "mute")}
            </Button>
            <Button
              ref={primary}
              variant="danger"
              className="flex-1"
              iconLeft={<PhoneOff />}
              onClick={hangUp}
            >
              {t("hangUp")}
            </Button>
          </div>
        )}
        <p className="text-secondary text-text-muted">{t("notice")}</p>
      </footer>
    </aside>,
    document.body,
  );
}

function Line({ said, name }: { said: Spoken; name: string }) {
  const t = useTranslations("secretary.call");
  const mine = said.by === "me";
  return (
    <li className={cn("flex flex-col gap-0.5", mine && "items-end text-end")}>
      <span className="text-secondary text-text-muted">{mine ? t("me") : name}</span>
      <span
        className={cn(
          "rounded-lg px-3 py-2 text-start text-body text-text",
          mine ? "ms-8 bg-primary-subtle" : "me-8 border border-border bg-surface",
        )}
      >
        {said.text}
      </span>
    </li>
  );
}

function useCall(actions: CallActions) {
  const report = useProblem();
  const [state, setState] = useState<CallState>(NEW_CALL);
  const [attempt, setAttempt] = useState(0);
  const line = useRef<CallLine | null>(null);
  const latest = useRef({ actions, report });
  useEffect(() => {
    latest.current = { actions, report };
  });
  useEffect(() => {
    let shown = true;
    // After React's double run in development, only the second one calls.
    const timer = window.setTimeout(() => {
      const next = new CallLine(
        latest.current.actions,
        (s) => shown && setState(s),
        (problem) => latest.current.report(problem),
      );
      line.current = next;
      void next.start();
    }, 0);
    return () => {
      shown = false;
      window.clearTimeout(timer);
      line.current?.hangUp();
      line.current = null;
    };
  }, [attempt]);
  return {
    state,
    again: useCallback(() => {
      setState(NEW_CALL);
      setAttempt((n) => n + 1);
    }, []),
    hangUp: useCallback(() => line.current?.hangUp(), []),
    mute: useCallback((muted: boolean) => line.current?.mute(muted), []),
    switchTo: useCallback((side: Side) => void line.current?.switchTo(side), []),
  };
}

/** Whole seconds since the call was answered; stays on the last one afterwards. */
function useSeconds(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const since = Date.now();
    const tick = () => setSeconds(Math.floor((Date.now() - since) / 1000));
    // At once too, so a second call doesn't start with the first one's length.
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [running]);
  return seconds;
}
