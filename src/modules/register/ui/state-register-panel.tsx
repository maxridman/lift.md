"use client";

import { Landmark, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatDate } from "@/platform/dates";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  DateText,
  DescriptionList,
  Dialog,
  EmptyState,
  StatusBadge,
  useActionRunner,
} from "@/ui";

import type { RegisterField } from "../schemas";
import type { ClientRegisterInfo, RegisterDifference } from "../service/company";

export type UpdateFromRegister = (input: {
  clientId: string;
  expectedUpdatedAt: string;
  fields: RegisterField[];
}) => Promise<ActionResult<unknown>>;

/** A founder's share in basis points as "50,00 %" (integers only). */
export function formatShare(bp: number): string {
  return `${Math.trunc(bp / 100)},${String(bp % 100).padStart(2, "0")} %`;
}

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
  const leaders = company.roles.filter((r) => r.kind !== "founder");
  const founders = company.roles.filter((r) => r.kind === "founder");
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
        <DescriptionList
          columns={2}
          items={[
            {
              label: t("status"),
              value: (
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge domain="company" status={company.status as "active"} />
                  {company.liquidatedOn ? (
                    <span>{t("liquidatedOn", { date: formatDate(company.liquidatedOn) })}</span>
                  ) : null}
                </span>
              ),
            },
            {
              label: t("name"),
              value: company.name,
              wide: true,
            },
            { label: tc("legalForm"), value: company.legalForm ?? "—" },
            {
              label: tc("idno"),
              value: company.idno ? <span className="numeric">{company.idno}</span> : "—",
            },
            { label: tc("legalAddress"), value: company.address ?? "—", wide: true },
            {
              label: t("registeredOn"),
              value: company.registeredOn ? <DateText value={company.registeredOn} /> : "—",
            },
            {
              label: t("snapshotDate"),
              value: company.snapshotDate ? <DateText value={company.snapshotDate} /> : "—",
            },
            {
              label: t("leaders"),
              wide: true,
              value:
                leaders.length === 0 ? (
                  "—"
                ) : (
                  <ul className="flex flex-col gap-1">
                    {leaders.map((r) => (
                      <li key={`${r.personName}|${r.roleText ?? ""}`}>
                        {r.personName}
                        {r.roleText ? (
                          <span className="text-text-muted"> · {r.roleText}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ),
            },
            {
              label: t("founders"),
              wide: true,
              value:
                founders.length === 0 ? (
                  "—"
                ) : (
                  <ul className="flex flex-col gap-1">
                    {founders.map((r) => (
                      <li key={`${r.personName}|${r.shareBp ?? ""}`}>
                        {r.personName}
                        {r.shareBp !== null ? (
                          <span className="text-text-muted numeric">
                            {" "}
                            · {formatShare(r.shareBp)}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ),
            },
            {
              label: t("activities"),
              wide: true,
              value:
                company.activities.length === 0 ? (
                  "—"
                ) : (
                  <ul className="flex flex-col gap-1">
                    {company.activities.map((a) => (
                      <li key={`${a.licensed}|${a.code}`} className="flex flex-wrap gap-2">
                        <span className="numeric">{a.code}</span>
                        <span>{a.name ?? "—"}</span>
                        {a.licensed ? <Badge>{t("licensed")}</Badge> : null}
                      </li>
                    ))}
                  </ul>
                ),
            },
          ]}
        />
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
