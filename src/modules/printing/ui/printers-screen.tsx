"use client";

import { Copy, FlaskConical, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Input,
  PageHeader,
  SchemaFormDrawer,
  useActionRunner,
  useRefreshWhile,
  useToast,
} from "@/ui";

import type { PrintJobWithPreview } from "../service/jobs";
import { addPrinterSchema, type PrinterView } from "../service/printers";
import { PrintJobsCard } from "./print-jobs-card";
import { type PrinterActions, PrinterCard } from "./printer-card";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

interface Secret {
  serial: string;
  secret: string;
}

/**
 * Administration, Printers (ADR-072, printing.printers.manage): the office
 * Zebra and the demo printer, their status, test prints and recent jobs.
 * A printer's secret is shown once, with the setup steps.
 */
export function PrintersScreen({
  printers,
  jobs,
  setupUrl,
  actions,
}: {
  printers: readonly PrinterView[];
  jobs: readonly PrintJobWithPreview[];
  setupUrl: string | null;
  actions: PrinterActions & { add: Action; addDemo: Action; cancel: Action };
}) {
  const t = useTranslations("printers");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<Secret | null>(null);
  const [busy, setBusy] = useState(false);
  const hasDemo = printers.some((p) => p.kind === "demo");
  // Refresh while a job moves on or a printer is still coming online.
  useRefreshWhile(
    jobs.some((j) => j.status === "queued" || j.status === "sending") ||
      printers.some(
        (p) =>
          p.enabled && p.kind === "demo" && p.status === "offline" && p.demoState !== "offline",
      ),
  );

  const addDemo = async () => {
    setBusy(true);
    try {
      await run(() => actions.addDemo({ name: t("demoName") }), t("demoAdded"));
    } catch {
      // Shown by run().
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <div className="flex flex-wrap gap-2">
            {!hasDemo ? (
              <Button
                variant="secondary"
                iconLeft={<FlaskConical />}
                loading={busy}
                onClick={() => void addDemo()}
              >
                {t("addDemo")}
              </Button>
            ) : null}
            <Button data-guide="printers.new" iconLeft={<Plus />} onClick={() => setAdding(true)}>
              {t("add")}
            </Button>
          </div>
        }
      />
      <div className="flex flex-col gap-6">
        {printers.length === 0 ? (
          <Card>
            <EmptyState title={t("empty")} description={t("emptyHint")} />
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {printers.map((printer) => (
              <PrinterCard
                key={printer.id}
                printer={printer}
                actions={actions}
                onSecret={setSecret}
              />
            ))}
          </div>
        )}
        <PrintJobsCard
          jobs={jobs}
          printerNames={new Map(printers.map((p) => [p.id, p.name]))}
          cancel={actions.cancel}
        />
      </div>
      {adding ? (
        <SchemaFormDrawer
          open
          onOpenChange={setAdding}
          formId="add-printer"
          title={t("add")}
          intro={t("addIntro")}
          schema={addPrinterSchema}
          defaults={{ name: "", serial: "" }}
          fields={[
            { name: "name", label: t("fields.name"), required: true, hint: t("nameHint") },
            { name: "serial", label: t("fields.serial"), required: true, hint: t("serialHint") },
          ]}
          action={actions.add}
          success={t("added")}
          onDone={(value) => {
            const created = value as Secret;
            setSecret({ serial: created.serial, secret: created.secret });
          }}
        />
      ) : null}
      {secret ? (
        <SecretDialog secret={secret} setupUrl={setupUrl} onClose={() => setSecret(null)} />
      ) : null}
    </>
  );
}

/** The printer's secret, once, with the Weblink setup steps. */
function SecretDialog({
  secret,
  setupUrl,
  onClose,
}: {
  secret: Secret;
  setupUrl: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("printers.secret");
  const toast = useToast();
  const copy = () =>
    // `navigator.clipboard` is missing outside a secure context: the catch covers that too.
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(secret.secret))
      .then(() => toast.add({ tone: "success", title: t("copied") }))
      .catch(() => toast.add({ tone: "danger", title: t("copyFailed") }));
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title")}
      description={t("once")}
      footer={<Button onClick={onClose}>{t("done")}</Button>}
    >
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <Input readOnly value={secret.secret} aria-label={t("label")} className="font-mono" />
          <Button variant="secondary" iconLeft={<Copy />} onClick={copy}>
            {t("copy")}
          </Button>
        </div>
        <ol className="flex list-decimal flex-col gap-2 ps-5 text-text">
          <li>{t("step1")}</li>
          <li>
            {setupUrl ? (
              t("step2", { url: setupUrl })
            ) : (
              <span className="text-text-muted">{t("step2Missing")}</span>
            )}
          </li>
          <li>{t("step3", { serial: secret.serial })}</li>
          <li>{t("step4")}</li>
        </ol>
      </div>
    </Dialog>
  );
}
