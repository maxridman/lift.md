"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  buttonVariants,
  Card,
  DescriptionList,
  FieldLayout,
  MoneyText,
  StatusBadge,
} from "@/ui";

import type { ElevatorDetail } from "../service/queries";

/**
 * The phone page a sticker scan opens (docs/ARCHITECTURE.md section 6). M1
 * shows register data only; history, visits and reports join in M2.
 */
export function FieldElevatorScreen({ elevator: e }: { elevator: ElevatorDetail }) {
  const t = useTranslations("register");
  const tf = useTranslations("field");
  const address = e.building
    ? `${e.building.addressLine}${e.entrance ? `, ${e.entrance}` : ""}, ${e.building.locality}`
    : undefined;
  return (
    <FieldLayout
      title={e.internalCode}
      subtitle={address}
      stickyActions={
        <Link
          href={`/register/elevators/${e.id}`}
          className={buttonVariants({ variant: "secondary", size: "lg" })}
        >
          {tf("openInRegister")}
        </Link>
      }
    >
      <div className="flex items-center gap-2">
        <StatusBadge domain="elevator" status={e.status} size="md" />
        {e.building ? (
          <Badge tone={e.building.type === "commercial" ? "warning" : "neutral"}>
            {t(`building.types.${e.building.type}`)}
          </Badge>
        ) : null}
      </div>
      <Card title={t("elevator.service")}>
        <DescriptionList
          items={[
            { label: t("elevator.client"), value: e.clientName ?? "—" },
            {
              label: t("elevator.contract"),
              value: e.contractNumber
                ? t("contract.titleNumber", { number: e.contractNumber })
                : t("elevator.noContract"),
            },
            ...(e.monthlyFeeBani !== null
              ? [{ label: t("fee.monthly"), value: <MoneyText bani={e.monthlyFeeBani} /> }]
              : []),
          ]}
        />
      </Card>
      <Card title={t("elevator.equipment")}>
        <DescriptionList
          items={[
            { label: t("elevator.kind"), value: t(`elevator.kinds.${e.kind}`) },
            { label: t("elevator.registrationNo"), value: e.registrationNo ?? "—" },
            { label: t("elevator.manufacturer"), value: e.manufacturer ?? "—" },
            { label: t("elevator.model"), value: e.model ?? "—" },
            { label: t("elevator.capacityKg"), value: e.capacityKg ?? "—" },
            { label: t("elevator.stops"), value: e.stops ?? "—" },
          ]}
        />
      </Card>
    </FieldLayout>
  );
}

/** What a scan shows when the sticker can't open an elevator. */
export function ScanStateScreen({
  state,
  phone,
}: {
  state: "replaced" | "unknown" | "forbidden";
  phone: string | null;
}) {
  const tf = useTranslations("field");
  return (
    <FieldLayout
      title={tf(`${state}Title`)}
      stickyActions={
        <>
          {phone ? (
            <a
              href={`tel:${phone.replace(/[^+0-9]/g, "")}`}
              className={buttonVariants({ variant: "primary", size: "lg" })}
            >
              {tf("callOffice")}
            </a>
          ) : null}
          <Link href="/" className={buttonVariants({ variant: "secondary", size: "lg" })}>
            {tf("home")}
          </Link>
        </>
      }
    >
      <Card>
        <p className="text-body text-text">{tf(`${state}Body`)}</p>
      </Card>
    </FieldLayout>
  );
}
