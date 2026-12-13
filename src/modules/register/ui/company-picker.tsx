"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { formatDate } from "@/platform/dates";
import { Alert, Field, type FormFiller, SearchCombobox, StatusBadge } from "@/ui";

import type { CompanyForForm, CompanyOption } from "../service/company";

export type SearchCompanies = (input: { q: string }) => Promise<ActionResult<CompanyOption[]>>;
export type CompanyDetails = (input: {
  idno: string;
}) => Promise<ActionResult<CompanyForForm | null>>;

const WARN = new Set(["in_liquidation", "insolvent", "liquidated", "removed"]);

/**
 * "Find in the State Register" at the top of the New Client form (ADR-062):
 * picking a company fills name, IDNO, legal form, legal address and the
 * administrator (saved as a contact); every field stays editable, and a
 * company not in the register is simply typed in. Warns about a company
 * that is not active (per the register, with the raw role) and about a
 * client that already has the IDNO.
 */
export function CompanyPicker({
  filler,
  search,
  details,
}: {
  filler: FormFiller;
  search: SearchCompanies;
  details: CompanyDetails;
}) {
  const t = useTranslations("register.companyLookup");
  const [picked, setPicked] = useState<CompanyOption | null>(null);
  const [extra, setExtra] = useState<CompanyForForm | null>(null);

  async function load(q: string): Promise<CompanyOption[]> {
    const result = await search({ q });
    if (!result.ok) throw new Error(result.problem.code);
    return result.data;
  }

  async function pick(company: CompanyOption) {
    setPicked(company);
    setExtra(null);
    filler.setValues({
      legalName: company.name,
      idno: company.idno ?? "",
      legalForm: company.legalFormShort ?? "",
      legalAddress: company.address ?? "",
      administrator: "",
    });
    if (!company.idno) return;
    const result = await details({ idno: company.idno });
    if (result.ok && result.data) {
      setExtra(result.data);
      if (result.data.administrator) {
        filler.setValues({ administrator: result.data.administrator });
      }
    }
  }

  // The warnings follow the IDNO in the form: typing another one drops them.
  const current = picked && (filler.values.idno ?? "") === (picked.idno ?? "") ? picked : null;
  const roles = (extra?.otherLeaders ?? [])
    .map((l) => (l.roleText ? `${l.personName} [${l.roleText}]` : l.personName))
    .join(", ");

  return (
    <div className="flex flex-col gap-3 rounded-md bg-surface-muted p-3">
      <Field label={t("label")} hint={t("hint")}>
        {(p) => (
          <SearchCombobox<CompanyOption>
            {...p}
            load={load}
            onSelect={(c) => void pick(c)}
            placeholder={t("placeholder")}
            toOption={(c) => ({
              key: c.idno ?? `${c.name}|${c.registeredOn ?? ""}`,
              label: c.name,
              hint: c.idno ?? undefined,
              detail: (
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge domain="company" status={c.status as "active"} size="sm" />
                  {c.address ? <span className="truncate">{c.address}</span> : null}
                </span>
              ),
            })}
          />
        )}
      </Field>
      {current && WARN.has(current.status) ? (
        <Alert tone="warning" title={t(`status.${current.status}` as "status.liquidated")}>
          {t("perRegister", {
            date: extra?.snapshotDate ? formatDate(extra.snapshotDate) : "—",
          })}
          {current.liquidatedOn
            ? ` ${t("liquidatedOn", { date: formatDate(current.liquidatedOn) })}`
            : ""}
          {roles ? ` ${t("leaders", { roles })}` : ""}
        </Alert>
      ) : null}
      {current?.existingClient ? (
        <Alert tone="warning" title={t("duplicateTitle")}>
          <Link
            href={`/register/clients/${current.existingClient.id}`}
            className="text-primary underline underline-offset-2"
          >
            {t("duplicateLink", { name: current.existingClient.legalName })}
          </Link>
        </Alert>
      ) : null}
    </div>
  );
}
