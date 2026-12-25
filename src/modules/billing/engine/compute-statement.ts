import { formatMilli, quantityMilli, roundDiv } from "./arith";
import { canonicalJson, compare, sha256Hex } from "./canonical";
import {
  dayNumber,
  daysInMonth,
  fromCivil,
  intersect,
  length,
  type Span,
  span,
  toIso,
  unionLength,
} from "./days";
import {
  type Bani,
  ENGINE_VERSION,
  type IdlePolicy,
  type LineKind,
  type StatementFeeOverride,
  type StatementInput,
  type StatementLineDraft,
  type StatementResult,
  type VatRuleInput,
  type WarningCode,
} from "./types";

/**
 * One contract's statement for one month (docs/ARCHITECTURE.md sections
 * 5.2 to 5.4): a fee line per covered elevator, pro-rated by the contract's
 * idle policy, then a line per approved part; VAT per line by the rule in
 * force on the month's last day. Pure, total and deterministic: it throws
 * only on programmer errors, never on business states (those become
 * warnings). The service guarantees what it throws on: one unit per
 * elevator, parts of this contract's elevators billed in this month, VAT
 * rules that don't overlap (a database exclusion constraint).
 */
export function computeStatement(input: StatementInput): StatementResult {
  if (input.engineVersion !== ENGINE_VERSION) {
    throw new RangeError(`engine ${ENGINE_VERSION} can't compute ${input.engineVersion}`);
  }
  const { year, month } = input.period;
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`bad period ${year}-${month}`);
  }
  const days = daysInMonth(year, month);
  const monthSpan: Span = {
    start: fromCivil(year, month, 1),
    end: fromCivil(year, month, 1) + days,
  };
  const taxPoint = toIso(monthSpan.end - 1);
  const validity = span(input.contract.validity);
  const warnings: StatementResult["warnings"] = [];
  const warn = (code: WarningCode, ref: string) => warnings.push({ code, ref });

  const vat = (buildingType: string, lineKind: LineKind, ref: string) => {
    const day = dayNumber(taxPoint);
    const matches = input.vatRules.filter(
      (r) =>
        r.buildingType === buildingType &&
        r.lineKind === lineKind &&
        span(r.effective).start <= day &&
        day < span(r.effective).end,
    );
    if (matches.length > 1)
      throw new RangeError(`overlapping VAT rules for ${buildingType}/${lineKind}`);
    const rule: VatRuleInput | undefined = matches[0];
    if (!rule) warn("NO_VAT_RULE", ref);
    return rule ?? null;
  };
  const priced = (net: Bani, rule: VatRuleInput | null) => {
    const exempt = !rule || rule.treatment === "exempt" || rule.treatment === "zero";
    const rateBp = exempt ? 0 : rule.rateBp;
    if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10000)
      throw new RangeError("bad VAT rate");
    const vatBani = exempt ? 0n : roundDiv(net * BigInt(rateBp), 10000n);
    return {
      vatRuleId: rule?.id ?? null,
      vatTreatment: rule?.treatment ?? null,
      vatRateBp: rateBp,
      vatBani,
      totalBani: net + vatBani,
    };
  };

  const unitsByElevator = new Map(input.units.map((u) => [u.elevatorId, u]));
  if (unitsByElevator.size !== input.units.length)
    throw new RangeError("an elevator is on two units");

  const overrides = overridesByUnit(input);

  const feeLines: Omit<StatementLineDraft, "lineNo">[] = [];
  for (const unit of [...input.units].sort(
    (a, b) =>
      compare(a.elevatorCode, b.elevatorCode) || compare(a.contractUnitId, b.contractUnitId),
  )) {
    if (unit.monthlyFeeBani < 0n) throw new RangeError("negative fee");
    const contractMonth = intersect(monthSpan, validity);
    const covered = contractMonth ? intersect(contractMonth, span(unit.coverage)) : null;
    const idleHere = input.idlePeriods
      .filter((p) => p.elevatorId === unit.elevatorId)
      .sort((a, b) => compare(a.id, b.id));
    for (const p of idleHere) {
      const inMonth = intersect(span(p.range), monthSpan);
      if (!inMonth) continue;
      const inside = covered ? intersect(inMonth, covered) : null;
      if (length(inMonth) > (inside ? length(inside) : 0)) warn("IDLE_OUTSIDE_COVERAGE", p.id);
    }
    if (!covered) continue;
    const idleSpans = idleHere.flatMap((p) => {
      const s = intersect(span(p.range), covered);
      return s ? [{ id: p.id, s }] : [];
    });
    const coveredDays = length(covered);
    const idleDays = unionLength(idleSpans.map((i) => i.s));
    const billableDays = coveredDays - idleDays;
    const fee = unit.monthlyFeeBani;
    const base = roundDiv(fee * BigInt(coveredDays), BigInt(days));
    const computed = applyPolicy(input.contract.idlePolicy, {
      fee,
      base,
      days,
      billableDays,
      idleDays,
    });
    const override = overrides.get(unit.contractUnitId);
    const net = override ? override.amountBani : computed;
    if (fee === 0n && !override) warn("ZERO_FEE", unit.contractUnitId);
    if (billableDays === 0) warn("FULLY_IDLE", unit.contractUnitId);
    const rule = vat(unit.building.type, "service_fee", unit.contractUnitId);
    feeLines.push({
      kind: "service_fee",
      sourceType: "contract_unit",
      sourceId: unit.contractUnitId,
      elevatorId: unit.elevatorId,
      elevatorCode: unit.elevatorCode,
      buildingId: unit.building.id,
      description: unit.descriptionRo,
      quantity: "1.000",
      unit: "lună",
      unitPriceBani: net,
      netBani: net,
      ...priced(net, rule),
      calculation: {
        kind: "service_fee",
        daysInMonth: days,
        coveredDays,
        idleDays,
        billableDays,
        monthlyFeeBani: fee.toString(),
        baseFeeBani: base.toString(),
        policy: input.contract.idlePolicy.kind,
        idle: idleSpans.map(({ id, s }) => ({
          id,
          from: toIso(s.start),
          to: toIso(s.end),
          days: length(s),
        })),
        ...(override ? { override: { id: override.id, computedBani: computed.toString() } } : {}),
      },
    });
  }

  const partLines: Omit<StatementLineDraft, "lineNo">[] = [...input.spareParts]
    .sort((a, b) => compare(a.installedOn, b.installedOn) || compare(a.id, b.id))
    .map((part) => {
      const unit = unitsByElevator.get(part.elevatorId);
      if (!unit) throw new RangeError(`part ${part.id} is for an elevator not on this contract`);
      if (part.unitPriceBani < 0n) throw new RangeError("negative part price");
      const installed = dayNumber(part.installedOn);
      if (installed < monthSpan.start || installed >= monthSpan.end) {
        throw new RangeError(`part ${part.id} is not billed in this month`);
      }
      const milli = quantityMilli(part.quantity);
      const net = roundDiv(milli * part.unitPriceBani, 1000n);
      const rule = vat(unit.building.type, "spare_part", part.id);
      return {
        kind: "spare_part" as const,
        sourceType: "spare_part_charge" as const,
        sourceId: part.id,
        elevatorId: unit.elevatorId,
        elevatorCode: unit.elevatorCode,
        buildingId: unit.building.id,
        description: part.name,
        quantity: formatMilli(milli),
        unit: part.unit,
        unitPriceBani: part.unitPriceBani,
        netBani: net,
        ...priced(net, rule),
        calculation: { kind: "spare_part" as const, quantityMilli: milli.toString() },
      };
    });

  const manualLines: Omit<StatementLineDraft, "lineNo">[] = [...(input.manualCharges ?? [])]
    .sort((a, b) => compare(a.id, b.id))
    .map((charge) => {
      const unit = unitsByElevator.get(charge.elevatorId);
      if (!unit) {
        throw new RangeError(`manual line ${charge.id} is for an elevator not on this contract`);
      }
      if (charge.unitPriceBani < 0n) throw new RangeError("negative manual line price");
      const milli = quantityMilli(charge.quantity);
      const net = roundDiv(milli * charge.unitPriceBani, 1000n);
      const rule = vat(unit.building.type, "manual", charge.id);
      return {
        kind: "manual" as const,
        sourceType: "manual_charge" as const,
        sourceId: charge.id,
        elevatorId: unit.elevatorId,
        elevatorCode: unit.elevatorCode,
        buildingId: unit.building.id,
        description: charge.description,
        quantity: formatMilli(milli),
        unit: charge.unit,
        unitPriceBani: charge.unitPriceBani,
        netBani: net,
        ...priced(net, rule),
        calculation: { kind: "manual" as const, quantityMilli: milli.toString() },
      };
    });

  const lines = [...feeLines, ...partLines, ...manualLines].map((line, i) => ({
    ...line,
    lineNo: i + 1,
  }));
  const sum = (pick: (l: StatementLineDraft) => Bani) =>
    lines.reduce((acc, l) => acc + pick(l), 0n);
  return {
    engineVersion: ENGINE_VERSION,
    lines,
    netBani: sum((l) => l.netBani),
    vatBani: sum((l) => l.vatBani),
    totalBani: sum((l) => l.totalBani),
    inputsHash: inputsHash(input),
    warnings: warnings.sort((a, b) => compare(a.code, b.code) || compare(a.ref, b.ref)),
  };
}

/** The amounts set by hand, by contract unit; throws on what the service must not pass. */
function overridesByUnit(input: StatementInput): Map<string, StatementFeeOverride> {
  const units = new Set(input.units.map((u) => u.contractUnitId));
  const byUnit = new Map<string, StatementFeeOverride>();
  for (const o of input.feeOverrides ?? []) {
    if (o.amountBani < 0n) throw new RangeError("negative amount set by hand");
    if (!units.has(o.contractUnitId)) {
      throw new RangeError(`amount ${o.id} is for a unit not on this contract`);
    }
    if (byUnit.has(o.contractUnitId)) throw new RangeError("a unit has two amounts set by hand");
    byUnit.set(o.contractUnitId, o);
  }
  return byUnit;
}

function applyPolicy(
  policy: IdlePolicy,
  v: { fee: Bani; base: Bani; days: number; billableDays: number; idleDays: number },
): Bani {
  switch (policy.kind) {
    case "pro_rata_calendar_days":
      return roundDiv(v.fee * BigInt(v.billableDays), BigInt(v.days));
    case "fixed_per_idle_day": {
      if (policy.perDayBani < 0n) throw new RangeError("negative per-day amount");
      const net = v.base - policy.perDayBani * BigInt(v.idleDays);
      return net > 0n ? net : 0n;
    }
    case "waive_if_idle_at_least":
      if (!Number.isInteger(policy.thresholdDays) || policy.thresholdDays < 1) {
        throw new RangeError("bad waive threshold");
      }
      return v.idleDays >= policy.thresholdDays ? 0n : v.base;
    case "no_adjustment":
      return v.base;
  }
}

/** sha256 of the canonical input: equal inputs, in any order, give one hash. */
export function inputsHash(input: StatementInput): string {
  return sha256Hex(canonicalJson(input));
}
