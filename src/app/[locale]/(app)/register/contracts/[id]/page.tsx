import { getContract, listElevators } from "@/modules/register";
import { ContractDetailScreen } from "@/modules/register/ui/contract-detail-screen";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { orNotFound, registerReader } from "../../_lib";
import {
  attachElevatorAction,
  cancelUnitAction,
  endCoverageAction,
  setMonthlyFeeAction,
  terminateContractAction,
} from "./actions";

export const dynamic = "force-dynamic";

/** Register: one contract, its covered elevators and fee periods. */
export default async function ContractPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await registerReader(locale);
  const contract = await orNotFound(getContract(getDb(), actor, id));
  const elevators = await listElevators(getDb(), actor, {
    clientId: contract.clientId,
    status: "active",
    limit: 200,
  });
  return (
    <>
      <ContractDetailScreen
        contract={contract}
        candidates={elevators.items.map((e) => ({
          id: e.id,
          value: e.id,
          label: e.internalCode,
          hint: `${e.addressLine}${e.entrance ? `, ${e.entrance}` : ""}`,
        }))}
        today={todayInChisinau(new Date())}
        actions={{
          setMonthlyFee: setMonthlyFeeAction,
          attachElevator: attachElevatorAction,
          endCoverage: endCoverageAction,
          cancelUnit: cancelUnitAction,
          terminateContract: terminateContractAction,
        }}
      />
      <EntityHistoryCard
        actor={actor}
        query={{
          entityType: "contract",
          entityId: contract.id,
          also: [{ entityType: "contract_unit", entityIds: contract.units.map((u) => u.id) }],
        }}
      />
    </>
  );
}
