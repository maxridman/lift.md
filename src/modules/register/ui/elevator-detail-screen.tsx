"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  fileHref,
  Button,
  Card,
  DateText,
  DescriptionList,
  MoneyText,
  PageHeader,
  PermissionGate,
  StatusBadge,
  usePermissions,
  SchemaFormDrawer,
  type LabelDrawing,
} from "@/ui";

import { updateElevatorAction } from "../actions";
import { updateElevatorSchema } from "../schemas";
import type { ElevatorQr } from "../service/qr";
import type { ElevatorDetail } from "../service/queries";
import { ElevatorPhoto } from "./elevator-photo";
import { elevatorDefaults, elevatorFields } from "./client-fields";
import { MissingSerialAlert } from "./missing-serial-alert";
import { ElevatorQrCard } from "./elevator-qr-card";

const linkClass = "text-text underline underline-offset-4 hover:text-primary";

/** One elevator: its equipment data, building, client, contract and (when visible) fee. */
export function ElevatorDetailScreen({
  elevator: e,
  feesVisible,
  qr,
  qrLabel,
  location,
  stop,
  signedCopy = null,
  linkUps,
  notice,
}: {
  elevator: ElevatorDetail;
  feesVisible: boolean;
  qr: ElevatorQr;
  /** The sticker as printed (sticker managers only). */
  qrLabel?: LabelDrawing | null;
  /** The location card (ADR-071), beside the sticker. */
  location?: ReactNode;
  /** An open stop today (servicing): the lift is out of service, reported or confirmed. */
  stop?: "reported" | "confirmed" | null;
  /** Its contract's signed copy (ADR-101), for readers of contract files. */
  signedCopy?: { fileId: string } | null;
  /** The dispatcher link and UPS card (ADR-118); the page adds servicing's dates. */
  linkUps?: ReactNode;
  /** A warning from servicing above the cards. */
  notice?: ReactNode;
}) {
  const t = useTranslations("register");
  const tn = useTranslations("nav");
  const permissions = usePermissions();
  const [editing, setEditing] = useState(false);
  const canPhoto = permissions.has("register.elevator.photo") && !e.archived;
  const dash = (v: string | number | null) => (v === null || v === "" ? "—" : v);

  return (
    <>
      <PageHeader
        title={e.internalCode}
        status={
          stop && e.status === "active" ? (
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge domain="elevator" status="idle" size="md" />
              <StatusBadge domain="idlePeriod" status={stop} size="md" />
            </span>
          ) : (
            <StatusBadge domain="elevator" status={e.status} size="md" />
          )
        }
        breadcrumbs={[
          { label: tn("groupRegister") },
          { label: t("elevators.title"), href: "/register/elevators" },
          { label: e.internalCode },
        ]}
        meta={
          e.building ? (
            <span>
              {e.building.addressLine}
              {e.entrance ? `, ${e.entrance}` : ""}, {e.building.locality}
            </span>
          ) : undefined
        }
        actions={
          <PermissionGate permissions={permissions} permission="register.elevator.write">
            <Button variant="secondary" iconLeft={<Pencil />} onClick={() => setEditing(true)}>
              {t("form.edit")}
            </Button>
          </PermissionGate>
        }
      />
      <MissingSerialAlert elevator={e} canAdd={permissions.has("register.elevator.serial")} />
      {notice}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={t("elevator.equipment")} className="xl:col-span-2">
          <DescriptionList
            columns={2}
            items={[
              { label: t("elevator.kind"), value: t(`elevator.kinds.${e.kind}`) },
              { label: t("elevator.entrance"), value: dash(e.entrance) },
              { label: t("elevator.registrationNo"), value: dash(e.registrationNo) },
              { label: t("elevator.serialNo"), value: dash(e.serialNo) },
              { label: t("elevator.manufacturer"), value: dash(e.manufacturer) },
              { label: t("elevator.model"), value: dash(e.model) },
              { label: t("elevator.capacityKg"), value: dash(e.capacityKg) },
              { label: t("elevator.stops"), value: dash(e.stops) },
              {
                label: t("elevator.commissionedOn"),
                value: e.commissionedOn ? <DateText value={e.commissionedOn} /> : "—",
              },
            ]}
          />
        </Card>
        <Card title={t("elevator.service")}>
          <DescriptionList
            items={[
              {
                label: t("elevator.client"),
                value: e.clientId ? (
                  <Link href={`/register/clients/${e.clientId}`} className={linkClass}>
                    {e.clientName}
                  </Link>
                ) : (
                  "—"
                ),
              },
              {
                label: t("building.type"),
                value: e.building ? (
                  <Badge tone={e.building.type === "commercial" ? "warning" : "neutral"}>
                    {t(`building.types.${e.building.type}`)}
                  </Badge>
                ) : (
                  "—"
                ),
              },
              {
                label: t("elevator.contract"),
                value: e.contractId ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={`/register/contracts/${e.contractId}`} className={linkClass}>
                      {t("contract.titleNumber", { number: e.contractNumber ?? "" })}
                    </Link>
                    {signedCopy ? (
                      <a
                        href={fileHref(signedCopy.fileId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={linkClass}
                      >
                        {t("contractFiles.elevatorSigned")}
                      </a>
                    ) : null}
                    {e.contractFileMissing ? (
                      <Badge tone="warning">{t("paperwork.noFile")}</Badge>
                    ) : null}
                    {e.draftContract ? (
                      <Badge tone="warning">{t("paperwork.notInActs")}</Badge>
                    ) : null}
                  </span>
                ) : (
                  t("elevator.noContract")
                ),
              },
              ...(feesVisible
                ? [
                    {
                      label: t("fee.monthly"),
                      value:
                        e.monthlyFeeBani === null ? "—" : <MoneyText bani={e.monthlyFeeBani} />,
                    },
                  ]
                : []),
            ]}
          />
        </Card>
        {linkUps}
        {e.photoFileId || canPhoto ? (
          <Card title={t("elevator.photo.title")}>
            <ElevatorPhoto
              elevatorId={e.id}
              code={e.internalCode}
              photoFileId={e.photoFileId}
              canWrite={canPhoto}
            />
          </Card>
        ) : null}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <ElevatorQrCard
          elevatorId={e.id}
          qr={qr}
          label={qrLabel ?? null}
          canManage={permissions.has("register.qr.manage")}
          active={e.status === "active" && !e.archived}
        />
        {location}
      </div>
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={setEditing}
          formId="edit-elevator"
          title={t("elevator.edit")}
          schema={updateElevatorSchema}
          defaults={elevatorDefaults({
            elevatorId: e.id,
            status: e.status,
            kind: e.kind,
            entrance: e.entrance ?? "",
            registrationNo: e.registrationNo ?? "",
            manufacturer: e.manufacturer ?? "",
            model: e.model ?? "",
            serialNo: e.serialNo ?? "",
            serialNoWas: e.serialNo ?? "",
            capacityKg: e.capacityKg,
            stops: e.stops,
            commissionedOn: e.commissionedOn,
          })}
          fields={elevatorFields(t, true)}
          action={updateElevatorAction}
          success={t("elevator.saved")}
        />
      ) : null}
    </>
  );
}
