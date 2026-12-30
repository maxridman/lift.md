import { listRequests, type RequestStatus } from "@/modules/procurement";
import { RequestsCard } from "@/modules/procurement/ui/requests-card";
import { itemsSummary } from "@/modules/procurement/ui/view";
import {
  canSeeFees,
  getElevator,
  getElevatorQr,
  getElevatorQrLabel,
  listContractFiles,
} from "@/modules/register";
import { ElevatorDetailScreen } from "@/modules/register/ui/elevator-detail-screen";
import { LinkUpsCard } from "@/modules/register/ui/link-ups-card";
import { LocationCard } from "@/modules/register/ui/location-card";
import {
  getElevatorHistory,
  getOpenIdlePeriod,
  getUpsDischarge,
  listAssignableStaff,
  listElevatorAssignees,
  listStoppedElevatorIds,
} from "@/modules/servicing";
import { AssigneesCard } from "@/modules/servicing/ui/assignees-card";
import { UpsDischargeButton, UpsDueAlert } from "@/modules/servicing/ui/ups-discharge";
import { linkedTaskViews } from "@/modules/tasks/ui/linked-tasks";
import { LinkedTasksCard } from "@/modules/tasks/ui/linked-tasks-card";
import { ServicingHistory } from "@/modules/servicing/ui/servicing-history";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { mapStyles } from "@/platform/map";

import { labelSettings } from "../../../../../api/v1/qr-labels-form";
import { EntityHistoryCard } from "../../../_history/entity-history-card";
import {
  assignElevatorsAction,
  loadServicingHistoryAction,
  recordUpsDischargeAction,
  unassignElevatorsAction,
} from "../../../servicing/actions";
import { orNotFound, registerReader } from "../../_lib";

export const dynamic = "force-dynamic";

/** Register: one elevator. */
export default async function ElevatorPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await registerReader(locale);
  const elevator = await orNotFound(getElevator(getDb(), actor, id));
  const canAssign = can(actor, "servicing.assignment.write") && can(actor, "servicing.log.write");
  const [qr, qrLabel, servicing, requests, assignees, staff, stopped, openStop, tasks, ups] =
    await Promise.all([
      getElevatorQr(getDb(), actor, id, serverEnv().QR_BASE_URL),
      // The sticker picture holds the secret QR URL: managers only, like the URL itself.
      can(actor, "register.qr.manage")
        ? labelSettings().then((settings) => getElevatorQrLabel(getDb(), actor, id, settings))
        : null,
      can(actor, "servicing.read")
        ? getElevatorHistory(getDb(), actor, { elevatorId: elevator.id })
        : null,
      can(actor, "procurement.read")
        ? listRequests(getDb(), actor, { elevatorId: elevator.id, limit: 50 })
        : null,
      can(actor, "servicing.read")
        ? listElevatorAssignees(getDb(), actor, { elevatorId: elevator.id })
        : null,
      canAssign ? listAssignableStaff(getDb(), actor) : null,
      can(actor, "register.map.read") ? listStoppedElevatorIds(getDb(), actor) : ([] as string[]),
      can(actor, "servicing.read")
        ? getOpenIdlePeriod(getDb(), actor, { elevatorId: elevator.id })
        : null,
      can(actor, "tasks.work")
        ? linkedTaskViews(getDb(), actor, { elevatorId: elevator.id })
        : null,
      can(actor, "servicing.read")
        ? getUpsDischarge(getDb(), actor, { elevatorId: elevator.id })
        : null,
    ]);
  // The contract's signed copy (ADR-101), for readers of contract files.
  const signedCopy =
    elevator.contractId && can(actor, "register.contract.files.read")
      ? ((await listContractFiles(getDb(), actor, elevator.contractId)).find((f) => f.signedCopy) ??
        null)
      : null;
  return (
    <>
      <ElevatorDetailScreen
        elevator={elevator}
        signedCopy={signedCopy}
        feesVisible={canSeeFees(actor)}
        qr={qr}
        qrLabel={qrLabel}
        stop={openStop?.status ?? null}
        notice={ups?.due ? <UpsDueAlert dueOn={ups.dueOn} /> : null}
        linkUps={
          <LinkUpsCard
            elevator={elevator}
            canEdit={can(actor, "register.elevator.link_ups")}
            discharge={ups}
            action={
              ups && can(actor, "servicing.log.write") ? (
                <UpsDischargeButton elevatorId={elevator.id} action={recordUpsDischargeAction} />
              ) : null
            }
          />
        }
        location={
          // The map needs register.map.read (its style and tiles routes check it too).
          elevator.building && can(actor, "register.map.read") ? (
            <LocationCard
              elevatorId={elevator.id}
              buildingId={elevator.building.id}
              label={`${elevator.building.addressLine}, ${elevator.building.locality}`}
              location={elevator.building.location}
              stopped={stopped.includes(elevator.id)}
              styles={mapStyles(process.env)}
              canWrite={can(actor, "register.location.write") && !elevator.archived}
            />
          ) : null
        }
      />
      {assignees ? (
        <AssigneesCard
          elevatorId={elevator.id}
          assignees={assignees}
          {...(staff
            ? {
                staff: staff.map((s) => ({ id: s.id, name: s.name })),
                assign: assignElevatorsAction,
                unassign: unassignElevatorsAction,
              }
            : {})}
        />
      ) : null}
      {servicing ? (
        <ServicingHistory
          elevatorId={elevator.id}
          initial={servicing}
          load={loadServicingHistoryAction}
        />
      ) : null}
      {requests ? (
        <RequestsCard
          linked
          requests={requests.map(({ request: r, firstItem, lineCount }) => ({
            id: r.id,
            number: r.number,
            status: r.status as RequestStatus,
            summary: itemsSummary(firstItem, lineCount),
          }))}
        />
      ) : null}
      {tasks ? <LinkedTasksCard tasks={tasks} /> : null}
      <EntityHistoryCard actor={actor} query={{ entityType: "elevator", entityId: elevator.id }} />
    </>
  );
}
