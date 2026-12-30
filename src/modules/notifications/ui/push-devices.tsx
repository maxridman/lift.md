"use client";

import { BellRing, Laptop, Smartphone, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";

import { Alert, Badge, Button, DateText, useActionRunner } from "@/ui";

import { removePushDeviceAction, sendTestPushAction } from "../actions";
import type { PushDeviceView } from "../service/push-devices";
import { forgetPush, thisDeviceId } from "./push-browser";
import { IphoneSteps } from "./push-offer";
import { pushChanged, subscribePush, usePush } from "./use-push";

const PHONES = ["iOS", "Android"];

/**
 * "My Devices" on the profile (ADR-119): turn pushes on in this browser, send
 * a test, and turn any of the person's devices off.
 */
export function PushDevices({
  devices,
  publicKey,
}: {
  devices: PushDeviceView[];
  publicKey: string;
}) {
  const t = useTranslations("push");
  const run = useActionRunner();
  const { state, busy, turnOn } = usePush(publicKey);
  const stored = useSyncExternalStore(subscribePush, thisDeviceId, () => null);
  const [pending, setPending] = useState<string | null>(null);
  const here = devices.find((d) => d.id === stored) ?? null;

  const act = async (what: string, work: () => Promise<unknown>) => {
    setPending(what);
    // The runner already showed the problem.
    await work().catch(() => undefined);
    setPending(null);
  };
  const turnOff = (id: string) =>
    act(id, async () => {
      await run(() => removePushDeviceAction({ deviceId: id }), t("turnedOff"));
      if (id !== stored) return;
      await forgetPush();
      pushChanged();
    });

  return (
    <section className="flex flex-col gap-3" data-testid="push-devices">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-card-title text-text">{t("devices")}</h3>
        {here && state === "on" ? (
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<BellRing />}
            loading={pending === "test"}
            onClick={() =>
              void act("test", () =>
                run(() => sendTestPushAction({ deviceId: here.id }), t("testSent")),
              )
            }
          >
            {t("sendTest")}
          </Button>
        ) : state === "off" || state === "on" ? (
          <Button size="sm" iconLeft={<BellRing />} loading={busy} onClick={() => void turnOn()}>
            {t("turnOnHere")}
          </Button>
        ) : null}
      </div>
      {state === "blocked" ? (
        <Alert tone="warning" title={t("blockedTitle")}>
          {t("blockedHow")}
        </Alert>
      ) : null}
      {state === "unsupported" ? (
        <p className="text-secondary text-text-muted">{t("unsupported")}</p>
      ) : null}
      {state === "ios" ? (
        <div>
          <p className="pb-2 text-secondary text-text-muted">{t("iphone.why")}</p>
          <IphoneSteps />
        </div>
      ) : null}
      {devices.length === 0 ? (
        <p className="text-body text-text-muted">{t("noDevices")}</p>
      ) : (
        <ul>
          {devices.map((d) => {
            // An app from the iPhone's Home Screen names no browser.
            const name =
              d.os === "iOS" && !d.browser
                ? t("iphoneApp")
                : [d.browser, d.os].filter(Boolean).join(", ") || t("unknownDevice");
            const Icon = d.os && PHONES.includes(d.os) ? Smartphone : Laptop;
            return (
              <li key={d.id} className="flex items-center gap-3 border-t border-border py-3">
                <Icon aria-hidden className="size-5 shrink-0 text-text-muted" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-body text-text">
                    {name}
                    {d.id === stored ? <Badge tone="success">{t("thisDevice")}</Badge> : null}
                  </p>
                  <p className="text-secondary text-text-muted">
                    {t("since")} <DateText value={d.createdAt} />
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<X />}
                  aria-label={t("turnOffNamed", { name })}
                  loading={pending === d.id}
                  disabled={pending !== null}
                  onClick={() => void turnOff(d.id)}
                >
                  {t("turnOff")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
