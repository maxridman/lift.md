"use client";

import { useTranslations } from "next-intl";

import { formatDate } from "@/platform/dates";
import { Badge, DateText, DescriptionList, StatusBadge } from "@/ui";

import type { RegisterCompanyDetail } from "../ports";

/** A founder's share in basis points as "50,00 %" (integers only). */
export function formatShare(bp: number): string {
  return `${Math.trunc(bp / 100)},${String(bp % 100).padStart(2, "0")} %`;
}

/**
 * What the state register says about one company (ADR-062): status (with the
 * register's own role text when a leader other than an administrator drives
 * it), name, legal form, IDNO, address, dates, leaders and roles, founders
 * and shares, activities. Presentational only; shared by the client page's
 * "State register" panel and the Company Search detail page. Founder and
 * leader names are personal data: callers render it only for companydir.read.
 */
export function CompanyRegisterDetails({ company }: { company: RegisterCompanyDetail }) {
  const t = useTranslations("register.stateRegister");
  const tc = useTranslations("register.client");
  const leaders = company.roles.filter((r) => r.kind !== "founder");
  const founders = company.roles.filter((r) => r.kind === "founder");
  // The register's raw wording ("Lichidator" ...), never a legal conclusion of ours.
  const rawRoles = [
    ...new Set(
      leaders
        .filter((r) => r.kind !== "administrator" && r.roleText)
        .map((r) => r.roleText as string),
    ),
  ];

  return (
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
              {company.status !== "active" && rawRoles.length > 0 ? (
                <span className="text-text-muted">
                  {t("rawRoles", { roles: rawRoles.join(", ") })}
                </span>
              ) : null}
            </span>
          ),
        },
        { label: t("name"), value: company.name, wide: true },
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
                    {r.roleText ? <span className="text-text-muted"> · {r.roleText}</span> : null}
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
                      <span className="text-text-muted numeric"> · {formatShare(r.shareBp)}</span>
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
  );
}
