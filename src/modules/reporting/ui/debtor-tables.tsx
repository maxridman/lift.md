"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { DateText, MoneyText, SortTh, useRowSort } from "@/ui";

import { RECEIVABLE_DEPARTMENTS } from "../engine/aging";
import type { StartFigures } from "../service/overview";

type Debtors = NonNullable<StartFigures["debtors"]>;

/** Overview > Debtors: what each department is owed. */
export function DebtorDepartments({ byDepartment }: { byDepartment: Debtors["byDepartment"] }) {
  const t = useTranslations("overview");
  const { rows, by } = useRowSort(RECEIVABLE_DEPARTMENTS, {
    department: (d) => t(`departments.${d}`),
    outstanding: (d) => byDepartment[d].outstandingBani,
    overdue: (d) => byDepartment[d].overdueBani,
  });
  return (
    <table className="mt-4 w-full text-body">
      <caption className="sr-only">{t("debtors.byDepartment")}</caption>
      <thead>
        <tr className="text-label text-text-muted">
          <SortTh {...by("department")} className="py-1 font-normal">
            {t("debtors.department")}
          </SortTh>
          <SortTh {...by("outstanding")} align="end" className="py-1 font-normal">
            {t("debtors.outstanding")}
          </SortTh>
          <SortTh {...by("overdue")} align="end" className="py-1 font-normal">
            {t("debtors.overdue")}
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d} className="border-t border-border">
            <td className="py-1.5">
              <Link
                href={`/billing/receivables?i.f.department=${d}`}
                className="text-primary hover:underline"
              >
                {t(`departments.${d}`)}
              </Link>
            </td>
            <td className="py-1.5 text-end">
              <MoneyText bani={byDepartment[d].outstandingBani} />
            </td>
            <td className="py-1.5 text-end">
              <MoneyText bani={byDepartment[d].overdueBani} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Overview > Debtors: the clients that owe the most, largest first. */
export function TopDebtors({ clients }: { clients: Debtors["clients"] }) {
  const t = useTranslations("overview");
  const { rows, by } = useRowSort(clients, {
    client: (c) => c.clientName,
    overdue: (c) => c.overdueBani,
    since: (c) => c.oldestDue,
  });
  return (
    <table className="mt-4 w-full text-body">
      <caption className="sr-only">{t("debtors.top")}</caption>
      <thead>
        <tr className="text-label text-text-muted">
          <SortTh {...by("client")} className="py-1 font-normal">
            {t("debtors.client")}
          </SortTh>
          <SortTh {...by("overdue")} align="end" className="py-1 font-normal">
            {t("debtors.overdue")}
          </SortTh>
          <SortTh {...by("since")} align="end" className="py-1 font-normal">
            {t("debtors.since")}
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => (
          <tr key={c.clientId} className="border-t border-border">
            <td className="py-1.5">
              <Link
                href={`/billing/clients/${c.clientId}`}
                className="text-primary hover:underline"
              >
                {c.clientName ?? "—"}
              </Link>
            </td>
            <td className="py-1.5 text-end">
              <MoneyText bani={c.overdueBani} />
            </td>
            <td className="py-1.5 text-end">
              <DateText value={c.oldestDue} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
