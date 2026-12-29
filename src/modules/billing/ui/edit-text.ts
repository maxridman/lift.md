"use client";

import { useTranslations } from "next-intl";

import { formatAmount } from "@/platform/money";

import { stopLabel } from "../act-edits-model";
import type { StoredEdit } from "../act-view";

export interface EditText {
  what: string;
  /** Null where nothing was there before. */
  was: string | null;
  now: string;
}

const day = (iso: string) => `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const money = (bani: string | null | undefined) => (bani ? formatAmount(BigInt(bani)) : null);

/** One edit in words: what it is about, what was there and what it becomes. */
export function useEditText(month: string) {
  const t = useTranslations("billing.actEdits");
  const reasons = useTranslations("servicing.idleReasons");
  const kinds = useTranslations("register.elevator.kinds");
  return ({ edit, old, label, address }: StoredEdit): EditText => {
    const about = [label, address].filter(Boolean).join(", ");
    switch (edit.kind) {
      case "fee":
        return {
          what: t("texts.fee", { about }),
          was: money(old.quarterBani ?? old.overrideBani ?? old.feeBani),
          now: t(edit.scope === "month" ? "texts.feeMonth" : "texts.feeOnward", {
            amount: money(edit.amountBani)!,
          }),
        };
      case "number":
        return {
          what: [t("texts.number"), ...(old.otherActs ? [t("texts.otherActs")] : [])].join(". "),
          was: old.number ?? null,
          now: edit.number,
        };
      case "building_type":
        return {
          what: [
            t("texts.type", { about }),
            ...(old.alsoOn ? [t("texts.alsoOn", { numbers: old.alsoOn })] : []),
          ].join(". "),
          was: old.type === "commercial" ? t("types.commercial") : t("types.residential"),
          now: t(`types.${edit.type}`),
        };
      case "stop_add":
        return {
          what: t("texts.stops", { about }),
          was: null,
          now: `${stopLabel(edit.from, edit.lastDay, month)} · ${reasons(edit.reason)}`,
        };
      case "stop_remove":
        return {
          what: t("texts.stops", { about }),
          was: stopLabel(old.from!, old.lastDay ?? null, month),
          now: t("texts.stopGone"),
        };
      case "unit_add":
        return {
          what: edit.newElevator
            ? t("texts.newElevator", {
                kind: kinds(edit.newElevator.kind),
                about: [
                  address,
                  ...(edit.newElevator.newBuilding
                    ? [
                        t("texts.newBuilding", {
                          type: t(`types.${edit.newElevator.newBuilding.type}`),
                        }),
                      ]
                    : []),
                ].join(". "),
              })
            : t("texts.addElevator", { about }),
          was: old.contractNumber ? t("movedFrom", { number: old.contractNumber }) : null,
          now: t("texts.added", {
            from: day(edit.coverageFrom),
            amount: money(edit.feeBani)!,
          }).concat(old.ownAct ? `. ${t("texts.ownAct")}` : ""),
        };
      case "unit_remove":
        return {
          what: t("texts.removeElevator", { about }),
          was: null,
          now: t("texts.removed", { lastDay: day(edit.lastDay) }),
        };
      case "act_delete":
        return {
          what: t("texts.deleteAct", { reason: edit.reason }),
          was: null,
          now: t(old.approvedTotalBani ? "texts.correctionDeleted" : "texts.actDeleted"),
        };
    }
  };
}
