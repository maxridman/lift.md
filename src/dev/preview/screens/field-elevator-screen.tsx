"use client";
import { ClipboardPen, Package, PauseCircle, Phone, Wrench } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  DateText,
  DescriptionList,
  FieldLayout,
  StatusBadge,
  Timeline,
  ToastProvider,
  TooltipProvider,
  ShellProvider,
} from "@/ui";
import { clients, elevators, idlePeriods, visits } from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";
import { ReportIdleDialog } from "./report-idle-dialog";

export { previewMarker };

/** QR scan target for technicians on a phone (FieldLayout). */
export function FieldElevatorScreen({ permissions }: { permissions: string[] }) {
  return (
    <ShellProvider
      initialPrefs={{ v: 1, sidebarCollapsed: false, density: "comfortable" }}
      permissions={permissions}
    >
      <TooltipProvider>
        <ToastProvider>
          <FieldElevator permissions={permissions} />
        </ToastProvider>
      </TooltipProvider>
    </ShellProvider>
  );
}

function FieldElevator({ permissions }: { permissions: string[] }) {
  const t = useTranslations("preview.field");
  const te = useTranslations("preview.elevator");
  const ti = useTranslations("preview.idle");
  const tc = useTranslations("preview.common");
  const [idleOpen, setIdleOpen] = useState(false);
  const elevator = elevators.find((e) => e.status === "idle") ?? elevators[0]!;
  const client = clients.find((c) => c.id === elevator.clientId)!;
  const open = idlePeriods.find((p) => p.elevatorId === elevator.id && p.to === null);
  const history = visits.filter((v) => v.elevatorId === elevator.id).slice(0, 3);
  const canLog = permissions.includes("servicing.log.write");

  return (
    <FieldLayout
      title={elevator.code}
      subtitle={`${elevator.address}, sc. ${elevator.entrance}`}
      backHref={screenHref("elevators")}
      stickyActions={
        canLog ? (
          <>
            <Button size="lg" className="w-full" iconLeft={<ClipboardPen />}>
              {t("logVisit")}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="lg"
                variant="secondary"
                iconLeft={<PauseCircle />}
                onClick={() => setIdleOpen(true)}
              >
                {open ? t("backInService") : ti("report")}
              </Button>
              <Button size="lg" variant="secondary" iconLeft={<Package />}>
                {t("requestPart")}
              </Button>
            </div>
          </>
        ) : (
          <Alert tone="info">{t("readOnly")}</Alert>
        )
      }
    >
      <div className="flex items-center justify-between gap-3">
        <StatusBadge domain="elevator" status={elevator.status} size="md" />
        <span className="text-secondary text-text-muted">{`${elevator.manufacturer} ${elevator.model} · ${elevator.year}`}</span>
      </div>

      {open ? (
        <Alert
          tone="warning"
          title={t("idleSince", { date: open.from.split("-").reverse().join(".") })}
        >
          {ti(`reasons.${open.reason}`)} · {open.reportedBy}
        </Alert>
      ) : null}

      <Card title={t("client")}>
        <DescriptionList
          columns={1}
          items={[
            { label: te("client"), value: client.name },
            { label: te("contact"), value: client.contactName },
            { label: tc("cityLabel"), value: tc(`city.${client.city}`) },
          ]}
        />
        <a
          href={`tel:${client.phone.replace(/\s/g, "")}`}
          className={buttonVariants({ variant: "secondary", size: "lg", className: "mt-4 w-full" })}
        >
          <Phone />
          {client.phone}
        </a>
      </Card>

      <Card title={t("lastVisits")}>
        <Timeline
          items={history.map((v) => ({
            id: v.id,
            at: <DateText value={v.at} format="datetime" />,
            actor: v.technician,
            summary: v.note,
            icon: <Wrench />,
          }))}
        />
      </Card>

      <ReportIdleDialog open={idleOpen} onOpenChange={setIdleOpen} elevatorCode={elevator.code} />
    </FieldLayout>
  );
}
