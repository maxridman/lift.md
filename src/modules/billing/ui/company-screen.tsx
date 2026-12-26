"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  DateText,
  DescriptionList,
  EmptyState,
  PageHeader,
  SchemaFormDrawer,
} from "@/ui";

import { companyProfileSchema } from "../schemas";
import type { CompanyProfile } from "../service/company";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const FIELDS = [
  "legalName",
  "idno",
  "vatCode",
  "officeAddress",
  "legalAddress",
  "phone",
  "email",
  "website",
  "iban",
  "bankName",
  "signerName",
] as const;
const REQUIRED = new Set(["legalName", "idno", "officeAddress", "legalAddress", "signerName"]);

/**
 * The company's details printed on statements and invoices (M2 phase 8,
 * ADR-052). Approval copies them into each statement, so a change applies
 * to statements approved afterwards. Editing needs billing settings
 * permission (billing.vat_rule.write); the service checks again.
 */
export function CompanyScreen({
  profile,
  canWrite,
  save,
}: {
  profile: CompanyProfile | null;
  canWrite: boolean;
  save: Action;
}) {
  const t = useTranslations("billing.company");
  const tn = useTranslations("nav");
  const [open, setOpen] = useState(false);

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("title") }]}
        actions={
          canWrite ? (
            <Button
              data-guide="company.edit"
              variant={profile ? "secondary" : "primary"}
              iconLeft={<Pencil />}
              onClick={() => setOpen(true)}
            >
              {profile ? t("edit") : t("add")}
            </Button>
          ) : null
        }
      />
      <Card>
        {profile ? (
          <DescriptionList
            columns={2}
            items={[
              ...FIELDS.map((f) => ({
                label: t(`fields.${f}`),
                value: profile[f] ?? "—",
                wide: f === "officeAddress" || f === "legalAddress",
              })),
              {
                label: t("updatedAt"),
                value: <DateText value={profile.updatedAt} format="datetime" />,
              },
            ]}
          />
        ) : (
          <EmptyState title={t("empty")} description={t("emptyHint")} />
        )}
      </Card>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="company-profile"
          title={profile ? t("edit") : t("add")}
          intro={t("intro")}
          schema={companyProfileSchema}
          defaults={Object.fromEntries(FIELDS.map((f) => [f, profile?.[f] ?? ""]))}
          fields={FIELDS.map((f) => ({
            name: f,
            label: t(`fields.${f}`),
            required: REQUIRED.has(f),
            ...(f === "email" ? { kind: "email" as const } : {}),
            ...(f === "phone" ? { kind: "tel" as const } : {}),
          }))}
          action={save}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
