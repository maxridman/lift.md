"use client";

import { KeyRound, Power, Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  Field,
  Select,
  StatusBadge,
  useActionRunner,
} from "@/ui";

import { DEMO_STATES, type DemoState } from "../engine/status";
import type { PrinterView } from "../service/printers";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface PrinterActions {
  update: Action;
  rotate: Action;
  testPrint: Action;
}

/** One printer: status, Test Print, New Secret, Disable; the demo printer also gets its state. */
export function PrinterCard({
  printer,
  actions,
  onSecret,
}: {
  printer: PrinterView;
  actions: PrinterActions;
  onSecret: (secret: { serial: string; secret: string }) => void;
}) {
  const t = useTranslations("printers");
  const run = useActionRunner();
  const [confirm, setConfirm] = useState<"disable" | "secret" | null>(null);
  const [busy, setBusy] = useState(false);
  const demo = printer.kind === "demo";

  const act = async (call: () => Promise<ActionResult<unknown>>, done: string) => {
    setBusy(true);
    try {
      return await run(call, done);
    } finally {
      setBusy(false);
    }
  };

  const detail = printer.statusDetail
    ? printer.statusDetail
        .split(",")
        .map((code) => t(`jobs.errors.${code}` as never))
        .join(", ")
    : null;

  return (
    <Card
      title={printer.name}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {printer.enabled ? (
            <StatusBadge domain="printer" status={printer.status} />
          ) : (
            <Badge>{t("disabled")}</Badge>
          )}
          <Badge tone="info">{demo ? t("kind.demo") : t("kind.zebra")}</Badge>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <DescriptionList
          columns={2}
          items={[
            {
              label: t("fields.serial"),
              value: <span className="font-mono">{printer.serial}</span>,
            },
            {
              label: t("lastSeen"),
              value: printer.lastSeenAt ? (
                <DateText value={printer.lastSeenAt} format="datetime" />
              ) : (
                t("never")
              ),
            },
            ...(detail ? [{ label: t("problem"), value: detail }] : []),
          ]}
        />
        {demo && printer.enabled ? (
          <Field label={t("demoState")} hint={t("demoStateHint")}>
            <Select<DemoState>
              value={printer.demoState}
              disabled={busy}
              options={DEMO_STATES.map((state) => ({
                value: state,
                label: t(`demoStates.${state}`),
              }))}
              onChange={(state) => {
                if (!state || state === printer.demoState) return;
                void act(
                  () => actions.update({ id: printer.id, demoState: state }),
                  t("demoStateSaved"),
                ).catch(() => undefined);
              }}
            />
          </Field>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {printer.enabled ? (
            <Button
              data-guide="printers.test"
              variant="secondary"
              iconLeft={<Printer />}
              loading={busy}
              onClick={() =>
                void act(() => actions.testPrint({ printerId: printer.id }), t("testSent")).catch(
                  () => undefined,
                )
              }
            >
              {t("testPrint")}
            </Button>
          ) : null}
          {!demo ? (
            <Button
              variant="secondary"
              iconLeft={<KeyRound />}
              onClick={() => setConfirm("secret")}
            >
              {t("newSecret")}
            </Button>
          ) : null}
          {printer.enabled ? (
            <Button variant="ghost" iconLeft={<Power />} onClick={() => setConfirm("disable")}>
              {t("disable")}
            </Button>
          ) : (
            <Button
              variant="secondary"
              iconLeft={<Power />}
              loading={busy}
              onClick={() =>
                void act(
                  () => actions.update({ id: printer.id, enabled: true }),
                  t("enabled"),
                ).catch(() => undefined)
              }
            >
              {t("enable")}
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirm === "disable"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("disableTitle", { name: printer.name })}
        description={t("disableBody")}
        confirmLabel={t("disable")}
        tone="danger"
        onConfirm={async () => {
          await act(() => actions.update({ id: printer.id, enabled: false }), t("disabledDone"));
          setConfirm(null);
        }}
      />
      <ConfirmDialog
        open={confirm === "secret"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("newSecretTitle")}
        description={t("newSecretBody")}
        confirmLabel={t("newSecret")}
        onConfirm={async () => {
          const result = (await act(
            () => actions.rotate({ id: printer.id }),
            t("secretIssued"),
          )) as {
            secret: string;
          };
          setConfirm(null);
          onSecret({ serial: printer.serial ?? "", secret: result.secret });
        }}
      />
    </Card>
  );
}
