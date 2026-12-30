import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { getElevator } from "@/modules/register";
import { FieldElevatorScreen } from "@/modules/register/ui/field-elevator-screen";
import { LinkUpsCard } from "@/modules/register/ui/link-ups-card";
import { getElevatorHistory, getOpenIdlePeriod, getUpsDischarge } from "@/modules/servicing";
import { FieldServicingButtons, OpenIdleNotice } from "@/modules/servicing/ui/field-servicing";
import { ServicingHistory } from "@/modules/servicing/ui/servicing-history";
import { UpsDischargeButton, UpsDueAlert } from "@/modules/servicing/ui/ups-discharge";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { mapStyles } from "@/platform/map";

import { orNotFound } from "../../../(app)/register/_lib";
import {
  addVisitAction,
  backInServiceAction,
  loadServicingHistoryAction,
  recordUpsDischargeAction,
  reportStoppedAction,
  requestPartAction,
} from "../../../(app)/servicing/actions";
import { FieldLocationCard } from "../../_field/field-location-card";

export const dynamic = "force-dynamic";

/**
 * The phone page a sticker opens (register.read), outside the desktop shell.
 * With servicing.read it adds the open stop, the history and the work
 * buttons (M2 phase 4).
 */
export default async function FieldElevatorPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "register.read")) notFound();
  const db = getDb();
  const elevator = await orNotFound(getElevator(db, actor, id));
  const where = (stopped: boolean) =>
    elevator.building && can(actor, "register.map.read") ? (
      <FieldLocationCard
        elevatorId={elevator.id}
        label={`${elevator.building.addressLine}, ${elevator.building.locality}`}
        location={elevator.building.location}
        stopped={stopped}
        styles={mapStyles(process.env)}
        canWrite={can(actor, "register.location.write") && !elevator.archived}
      />
    ) : null;
  const canSetPhoto = can(actor, "register.elevator.photo") && !elevator.archived;
  const canAddSerial = can(actor, "register.elevator.serial");
  const canLinkUps = can(actor, "register.elevator.link_ups");
  if (!can(actor, "servicing.read")) {
    return (
      <FieldElevatorScreen
        elevator={elevator}
        canSetPhoto={canSetPhoto}
        canAddSerial={canAddSerial}
        linkUps={<LinkUpsCard elevator={elevator} canEdit={canLinkUps} />}
      >
        {where(false)}
      </FieldElevatorScreen>
    );
  }

  const [openIdle, history, ups] = await Promise.all([
    getOpenIdlePeriod(db, actor, { elevatorId: elevator.id }),
    getElevatorHistory(db, actor, { elevatorId: elevator.id }),
    getUpsDischarge(db, actor, { elevatorId: elevator.id }),
  ]);
  return (
    <FieldElevatorScreen
      elevator={elevator}
      canSetPhoto={canSetPhoto}
      canAddSerial={canAddSerial}
      notice={
        <>
          {openIdle ? <OpenIdleNotice openIdle={openIdle} /> : null}
          {ups?.due ? <UpsDueAlert dueOn={ups.dueOn} /> : null}
        </>
      }
      linkUps={
        <LinkUpsCard
          elevator={elevator}
          canEdit={canLinkUps}
          discharge={ups}
          action={
            ups && can(actor, "servicing.log.write") ? (
              <UpsDischargeButton elevatorId={elevator.id} action={recordUpsDischargeAction} />
            ) : null
          }
        />
      }
      actions={
        <FieldServicingButtons
          elevatorId={elevator.id}
          openIdle={openIdle}
          can={{
            log: can(actor, "servicing.log.write"),
            idle: can(actor, "servicing.idle.write"),
            parts: can(actor, "servicing.parts.write"),
          }}
          actions={{
            addVisit: addVisitAction,
            reportStopped: reportStoppedAction,
            backInService: backInServiceAction,
            requestPart: requestPartAction,
          }}
        />
      }
    >
      {where(openIdle !== null)}
      <ServicingHistory
        elevatorId={elevator.id}
        initial={history}
        load={loadServicingHistoryAction}
      />
    </FieldElevatorScreen>
  );
}
