"use client";

import { BellRing, Share, SquarePlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";

import { Button, Card } from "@/ui";

import { isPhone } from "./push-browser";
import { usePush } from "./use-push";

const DISMISSED = "lift.push.not-now";
/** "Not Now" hides the card in this browser for this long. */
const NOT_NOW_MS = 30 * 24 * 60 * 60 * 1000;

function dismissedLately(): boolean {
  try {
    return Date.now() - Number(window.localStorage.getItem(DISMISSED) ?? 0) < NOT_NOW_MS;
  } catch {
    // Without storage the answer can't be kept: better quiet than asking on every page.
    return true;
  }
}
const noSubscribe = () => () => {};

/** Apple allows notifications only to the app on the Home Screen (iOS 16.4). */
export function IphoneSteps() {
  const t = useTranslations("push.iphone");
  const icon = "size-5 shrink-0 text-primary";
  const steps = [
    { id: "share", text: t("share"), icon: <Share aria-hidden className={icon} /> },
    { id: "add", text: t("add"), icon: <SquarePlus aria-hidden className={icon} /> },
    { id: "open", text: t("open"), icon: null },
    { id: "turnOn", text: t("turnOn"), icon: <BellRing aria-hidden className={icon} /> },
  ];
  return (
    <ol className="flex flex-col">
      {steps.map((step, i) => (
        <li key={step.id} className="flex items-center gap-3 border-t border-border py-3">
          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-secondary font-semibold text-primary"
          >
            {i + 1}
          </span>
          <span className="min-w-0 flex-1 text-body text-text">{step.text}</span>
          {step.icon}
        </li>
      ))}
    </ol>
  );
}

/**
 * "Turn on notifications on this computer?" on the start page and the field
 * home (ADR-119). Safari on an iPhone gets the Home Screen steps instead.
 * Nothing where pushes are on, blocked or impossible, or after "Not Now".
 */
export function PushOffer({ publicKey }: { publicKey: string | null }) {
  return publicKey ? <Offer publicKey={publicKey} /> : null;
}

function Offer({ publicKey }: { publicKey: string }) {
  const t = useTranslations("push");
  const { state, busy, turnOn } = usePush(publicKey);
  const earlier = useSyncExternalStore(noSubscribe, dismissedLately, () => true);
  const [dismissed, setDismissed] = useState(false);
  if (earlier || dismissed || (state !== "off" && state !== "ios")) return null;

  const notNow = () => {
    try {
      window.localStorage.setItem(DISMISSED, String(Date.now()));
    } catch {
      // Hidden until the page loads again.
    }
    setDismissed(true);
  };

  if (state === "ios") {
    return (
      <Card title={t("iphone.title")} description={t("iphone.why")} data-testid="push-offer">
        <IphoneSteps />
        <Button size="sm" variant="ghost" onClick={notNow}>
          {t("notNow")}
        </Button>
      </Card>
    );
  }
  return (
    <Card data-testid="push-offer">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary-subtle text-primary"
          >
            <BellRing className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-card-title text-text">
              {isPhone() ? t("askPhone") : t("askComputer")}
            </h2>
            <p className="text-secondary text-text-muted">{t("why")}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button loading={busy} onClick={() => void turnOn()}>
            {t("turnOn")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={notNow}>
            {t("notNow")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
