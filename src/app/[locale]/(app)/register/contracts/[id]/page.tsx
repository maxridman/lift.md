import { needsActEdit } from "@/modules/billing";
import { getContract, listContractFiles, listElevators } from "@/modules/register";
import { ContractFilesCard } from "@/modules/register/ui/contract-files-card";
import { can } from "@/platform/actor";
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
  setStatementCycleAction,
  terminateContractAction,
  updateContractAction,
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
  // Contract files (ADR-101): office roles read them; field roles see none.
  const files = can(actor, "register.contract.files.read")
    ? await listContractFiles(getDb(), actor, contract.id)
    : null;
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
          setStatementCycle: setStatementCycleAction,
          updateContract: updateContractAction,
        }}
        viaActs={await needsActEdit(getDb(), actor, { contractId: contract.id })}
      />
      <ContractFilesCard
        contract={contract}
        files={files}
        canWrite={can(actor, "register.contract.files")}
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
