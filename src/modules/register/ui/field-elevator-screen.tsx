"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  buttonVariants,
  Card,
  DescriptionList,
  FieldLayout,
  FoldCard,
  MoneyText,
  StatusBadge,
} from "@/ui";

import type { ElevatorDetail } from "../service/queries";
import { ElevatorPhoto } from "./elevator-photo";
import { MissingSerialAlert } from "./missing-serial-alert";

/**
 * The phone page a sticker scan opens (docs/ARCHITECTURE.md section 6): the
 * register data, with slots the page fills from servicing (M2 phase 4): the
 * work buttons (`actions`), the open stop (`notice`) and the history
 * (`children`). The register may not import servicing, so the page composes.
 */
export function FieldElevatorScreen({
  elevator: e,
  actions,
  notice,
  children,
  canSetPhoto = false,
  canAddSerial = false,
  linkUps,
}: {
  elevator: ElevatorDetail;
  /** `register.elevator.photo` on a live lift. */
  canSetPhoto?: boolean;
  /** `register.elevator.serial`: may fill in a missing serial number. */
  canAddSerial?: boolean;
  /** The dispatcher link and UPS card (ADR-118). */
  linkUps?: ReactNode;
  actions?: ReactNode;
  notice?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations("register");
  const tf = useTranslations("field");
  const address = e.building
    ? `${e.building.addressLine}${e.entrance ? `, ${e.entrance}` : ""}, ${e.building.locality}`
    : undefined;
  const registerLink = (
    <Link
      href={`/register/elevators/${e.id}`}
      className={buttonVariants({ variant: actions ? "ghost" : "secondary", size: "lg" })}
    >
      {tf("openInRegister")}
    </Link>
  );
  return (
    <FieldLayout
      title={e.internalCode}
      subtitle={address}
      backHref="/m"
      stickyActions={actions ?? registerLink}
    >
      <ElevatorPhoto
        elevatorId={e.id}
        code={e.internalCode}
        photoFileId={e.photoFileId}
        canWrite={canSetPhoto}
      />
      <div className="flex items-center gap-2">
        <StatusBadge domain="elevator" status={e.status} size="md" />
        {e.building ? (
          <Badge tone={e.building.type === "commercial" ? "warning" : "neutral"}>
            {t(`building.types.${e.building.type}`)}
          </Badge>
        ) : null}
      </div>
      {notice}
      <MissingSerialAlert elevator={e} canAdd={canAddSerial} />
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
      <FoldCard title={t("elevator.equipment")}>
        <DescriptionList
          items={[
            { label: t("elevator.kind"), value: t(`elevator.kinds.${e.kind}`) },
            { label: t("elevator.registrationNo"), value: e.registrationNo ?? "—" },
            { label: t("elevator.serialNo"), value: e.serialNo ?? "—" },
            { label: t("elevator.manufacturer"), value: e.manufacturer ?? "—" },
            { label: t("elevator.model"), value: e.model ?? "—" },
            { label: t("elevator.capacityKg"), value: e.capacityKg ?? "—" },
            { label: t("elevator.stops"), value: e.stops ?? "—" },
          ]}
        />
      </FoldCard>
      {linkUps}
      {children}
      {actions ? registerLink : null}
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
