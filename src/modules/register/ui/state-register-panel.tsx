"use client";

import { Landmark, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatDate } from "@/platform/dates";
import { Alert, Button, Card, Checkbox, Dialog, EmptyState, useActionRunner } from "@/ui";

import type { RegisterField } from "../schemas";
import type { ClientRegisterInfo, RegisterDifference } from "../service/company";
import { CompanyRegisterDetails, formatShare } from "./company-register-details";

export type UpdateFromRegister = (input: {
  clientId: string;
  expectedUpdatedAt: string;
  /** The snapshot the panel showed; the server refuses if the register has moved on. */
  registerSnapshotDate: string | null;
  fields: RegisterField[];
}) => Promise<ActionResult<unknown>>;

export { formatShare };

/**
 * "State register" on the client page (ADR-062): what the register says about
 * the client's company, as of its snapshot. The status is the register's
 * (with the raw roles), never a legal conclusion. Differences in name, legal
 * form or address are noted; "Update from register" copies the chosen ones.
 */
export function StateRegisterPanel({
  client,
  info,
  update,
}: {
  client: { id: string; updatedAt: string };
  info: ClientRegisterInfo;
  /** Present for holders of register.client.write on a current client. */
  update?: UpdateFromRegister;
}) {
  const t = useTranslations("register.stateRegister");
  const tc = useTranslations("register.client");
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Set<RegisterField>>(new Set());
  const [busy, setBusy] = useState(false);

  if (info.state !== "found") {
    return (
      <Card title={t("title")}>
        <EmptyState
          icon={Landmark}
          title={t("notInRegister")}
          description={info.state === "no_idno" ? t("noIdno") : t("notFound", { idno: info.idno })}
        />
      </Card>
    );
  }

  const { company, differences } = info;
  const label = (d: RegisterDifference) => tc(d.field);

  const openUpdate = () => {
    setChosen(new Set(differences.map((d) => d.field)));
    setOpen(true);
  };
  const apply = async () => {
    if (!update || chosen.size === 0) return;
    setBusy(true);
    try {
      await run(
        () =>
          update({
            clientId: client.id,
            expectedUpdatedAt: client.updatedAt,
            registerSnapshotDate: company.snapshotDate,
            fields: [...chosen],
          }),
        t("updated"),
      );
      setOpen(false);
    } catch {
      // the runner reported the problem; the dialog stays open
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={t("title")}
      description={
        company.snapshotDate
          ? t("perRegister", { date: formatDate(company.snapshotDate) })
          : undefined
      }
      actions={
        update && differences.length > 0 ? (
          <Button size="sm" variant="secondary" iconLeft={<RefreshCw />} onClick={openUpdate}>
            {t("update")}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        {differences.length > 0 ? (
          <Alert tone="info" title={t("differs")}>
            {differences.map(label).join(", ")}
          </Alert>
        ) : null}
        <CompanyRegisterDetails company={company} />
      </div>
      {update ? (
        <Dialog
          open={open}
          onOpenChange={(next) => (busy ? undefined : setOpen(next))}
          title={t("updateTitle")}
          description={t("updateBody")}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                {t("cancel")}
              </Button>
              <Button loading={busy} disabled={chosen.size === 0} onClick={() => void apply()}>
                {t("apply")}
              </Button>
            </>
          }
        >
          <ul className="flex flex-col gap-4">
            {differences.map((d) => (
              <li key={d.field}>
                <Checkbox
                  label={label(d)}
                  checked={chosen.has(d.field)}
                  onCheckedChange={(on) =>
                    setChosen((prev) => {
                      const next = new Set(prev);
                      if (on) next.add(d.field);
                      else next.delete(d.field);
                      return next;
                    })
                  }
                  description={
                    <span className="flex flex-col gap-0.5">
                      <span>
                        {t("now")}: {d.client ?? "—"}
                      </span>
                      <span>
                        {t("register")}: {d.register}
                      </span>
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
        </Dialog>
      ) : null}
    </Card>
  );
}
