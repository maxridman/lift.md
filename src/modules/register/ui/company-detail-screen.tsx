"use client";

import { CircleCheck, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import { formatDate } from "@/platform/dates";
import { Alert, Badge, Button, Card, PageHeader } from "@/ui";

import type { RegisterCompanyView } from "../service/company";
import { companyPrefill } from "./client-fields";
import { CompanyRegisterDetails } from "./company-register-details";
import { NewClientDrawer } from "./new-client-drawer";

const WARN = new Set(["in_liquidation", "insolvent", "liquidated", "removed"]);

/**
 * One company from Company Search (register.read, companydir.read; ADR-062):
 * everything the state register copy has about it. "Add as Client" (only
 * with register.client.write, and only when no client of ours has the IDNO)
 * opens the New Client form prefilled the same way as the form's register
 * picker; otherwise "Already a Client" links to that client.
 */
export function CompanyDetailScreen({
  view,
  canAdd,
  startAdding = false,
}: {
  view: RegisterCompanyView;
  /** The user holds register.client.write. */
  canAdd: boolean;
  /** Opened from a search row's "Add as Client": the form is open at once. */
  startAdding?: boolean;
}) {
  const t = useTranslations("register.companySearch");
  const ts = useTranslations("register.stateRegister");
  const tl = useTranslations("register.companyLookup");
  const tn = useTranslations("nav");
  const [adding, setAdding] = useState(startAdding && canAdd && !view.existingClient);
  const { company, existingClient } = view;
  const asOf = company.snapshotDate
    ? ts("perRegister", { date: formatDate(company.snapshotDate) })
    : undefined;

  const action = existingClient ? (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone="info" size="md">
        <CircleCheck className="size-3.5" aria-hidden />
        {t("alreadyClient")}
      </Badge>
      <Link
        href={`/register/clients/${existingClient.id}`}
        className="text-primary underline underline-offset-2"
      >
        {t("openClient", { name: existingClient.legalName })}
      </Link>
    </span>
  ) : canAdd ? (
    <Button iconLeft={<UserPlus />} onClick={() => setAdding(true)}>
      {t("addAsClient")}
    </Button>
  ) : undefined;

  return (
    <>
      <PageHeader
        title={company.name}
        description={company.idno ?? undefined}
        breadcrumbs={[
          { label: tn("groupRegister") },
          { label: tn("companySearch"), href: "/register/companies" },
          { label: company.idno ?? company.name },
        ]}
        actions={action}
      />
      <div className="flex flex-col gap-4">
        {WARN.has(company.status) ? (
          <Alert tone="warning" title={tl(`status.${company.status}` as "status.liquidated")}>
            {asOf ?? ""}
          </Alert>
        ) : null}
        <Card title={ts("title")} description={asOf}>
          <CompanyRegisterDetails company={company} />
        </Card>
      </div>
      {adding ? (
        <NewClientDrawer
          onOpenChange={setAdding}
          defaults={companyPrefill(
            { ...company, legalFormShort: view.legalFormShort },
            view.administrator,
          )}
        />
      ) : null}
    </>
  );
}
