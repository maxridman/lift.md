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
  type FeeMonth,
  type IdlePolicy,
  type LineKind,
  type StatementFeeOverride,
  type StatementIdlePeriod,
  type StatementInput,
  type StatementLineDraft,
  type StatementResult,
  type StatementUnit,
  type VatRuleInput,
  type WarningCode,
} from "./types";

/**
 * One contract's statement for one month, or for the months from `periodFrom`
 * to `period` (docs/ARCHITECTURE.md sections 5.2 to 5.4, ADR-113): a fee line
 * per covered elevator, pro-rated month by month by the contract's idle
 * policy and summed, then a line per approved part; VAT once per line, by the
 * rule in force on the last day. Pure, total and deterministic: it throws
 * only on programmer errors, never on business states (those become
 * warnings). The service guarantees what it throws on: one unit per
 * elevator, parts of this contract's elevators billed in this month, VAT
 * rules that don't overlap (a database exclusion constraint).
 */
export function computeStatement(input: StatementInput): StatementResult {
  if (input.engineVersion !== ENGINE_VERSION) {
    throw new RangeError(`engine ${ENGINE_VERSION} can't compute ${input.engineVersion}`);
  }
  const months = statementMonths(input);
  const several = input.periodFrom !== undefined;
  const period: Span = { start: months[0]!.span.start, end: months.at(-1)!.span.end };
  const taxPoint = toIso(period.end - 1);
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

  const unitsByElevator = groupUnits(input, several);

  const overrides = overridesByUnit(input);

  for (const units of unitsByElevator.values()) {
    const covered = units.flatMap((u) => intersect(span(u.coverage), validity) ?? []);
    for (const p of input.idlePeriods.filter((i) => i.elevatorId === units[0]!.elevatorId)) {
      const here = intersect(span(p.range), period);
      if (!here) continue;
      const inside = unionLength(covered.flatMap((c) => intersect(c, here) ?? []));
      if (length(here) > inside) warn("IDLE_OUTSIDE_COVERAGE", p.id);
    }
  }

  const feeLines: Omit<StatementLineDraft, "lineNo">[] = [];
  for (const unit of [...input.units].sort(
    (a, b) =>
      compare(a.elevatorCode, b.elevatorCode) || compare(a.contractUnitId, b.contractUnitId),
  )) {
    const coverage = intersect(span(unit.coverage), validity);
    const idleHere = input.idlePeriods
      .filter((p) => p.elevatorId === unit.elevatorId)
      .sort((a, b) => compare(a.id, b.id));
    const fees = months.flatMap((m) => {
      const covered = coverage ? intersect(m.span, coverage) : null;
      return covered
        ? [monthFee(input.contract.idlePolicy, m, covered, feeIn(unit, m, several), idleHere)]
        : [];
    });
    if (fees.length === 0) continue;
    const total = (pick: (f: MonthFee) => number) => fees.reduce((acc, f) => acc + pick(f), 0);
    const totalBani = (pick: (f: MonthFee) => Bani) => fees.reduce((acc, f) => acc + pick(f), 0n);
    const billableDays = total((f) => f.billableDays);
    const computed = totalBani((f) => f.net);
    const override = overrides.get(unit.contractUnitId);
    const net = override ? override.amountBani : computed;
    if (!override && fees.some((f) => f.fee === 0n)) warn("ZERO_FEE", unit.contractUnitId);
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
      unit: several ? "trimestru" : "lună",
      unitPriceBani: net,
      netBani: net,
      ...priced(net, rule),
      calculation: {
        kind: "service_fee",
        daysInMonth: length(period),
        coveredDays: total((f) => f.coveredDays),
        idleDays: total((f) => f.idleDays),
        billableDays,
        monthlyFeeBani: fees.at(-1)!.fee.toString(),
        baseFeeBani: totalBani((f) => f.base).toString(),
        policy: input.contract.idlePolicy.kind,
        idle: idleHere.flatMap(({ id, range }) => {
          const s = intersect(span(range), intersect(coverage!, period)!);
          return s ? [{ id, from: toIso(s.start), to: toIso(s.end), days: length(s) }] : [];
        }),
        ...(several ? { months: fees.map(feeMonth) } : {}),
        ...(override ? { override: { id: override.id, computedBani: computed.toString() } } : {}),
      },
    });
  }

  const partLines: Omit<StatementLineDraft, "lineNo">[] = [...input.spareParts]
    .sort((a, b) => compare(a.installedOn, b.installedOn) || compare(a.id, b.id))
    .map((part) => {
      const unit = unitsByElevator.get(part.elevatorId)?.[0];
      if (!unit) throw new RangeError(`part ${part.id} is for an elevator not on this contract`);
      if (part.unitPriceBani < 0n) throw new RangeError("negative part price");
      const billed = dayNumber(part.billedIn ?? part.installedOn);
      if (billed < period.start || billed >= period.end) {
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
      const unit = unitsByElevator.get(charge.elevatorId)?.[0];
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

interface StatementMonth {
  span: Span;
  days: number;
}

/** The months the statement covers, in order: one, or `periodFrom` to `period`. */
function statementMonths(input: StatementInput): StatementMonth[] {
  const last = input.period;
  const first = input.periodFrom ?? last;
  for (const { year, month } of [first, last]) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new RangeError(`bad period ${year}-${month}`);
    }
  }
  const count = (last.year - first.year) * 12 + last.month - first.month + 1;
  if (count < 1 || (input.periodFrom && count === 1) || count > 12) {
    throw new RangeError(`bad period of ${count} months`);
  }
  return Array.from({ length: count }, (_, i) => {
    const index = first.month - 1 + i;
    const year = first.year + Math.floor(index / 12);
    const month = (index % 12) + 1;
    const start = fromCivil(year, month, 1);
    const days = daysInMonth(year, month);
    return { span: { start, end: start + days }, days };
  });
}

/**
 * The units by elevator. Within one month an elevator has one unit; over
 * several it may leave the contract and come back, with periods that don't
 * overlap (a database exclusion constraint).
 */
function groupUnits(input: StatementInput, several: boolean): Map<string, StatementUnit[]> {
  const byElevator = new Map<string, StatementUnit[]>();
  for (const unit of input.units) {
    const others = byElevator.get(unit.elevatorId) ?? [];
    if (others.some((o) => !several || intersect(span(o.coverage), span(unit.coverage)))) {
      throw new RangeError("an elevator is on two units");
    }
    byElevator.set(unit.elevatorId, [...others, unit]);
  }
  return byElevator;
}

function feeIn(unit: StatementUnit, month: StatementMonth, several: boolean): Bani {
  const first = toIso(month.span.start);
  const fee = several
    ? unit.monthlyFees?.find((f) => f.month === first)?.feeBani
    : unit.monthlyFeeBani;
  if (fee === undefined) throw new RangeError(`unit ${unit.contractUnitId} has no fee in ${first}`);
  if (fee < 0n) throw new RangeError("negative fee");
  return fee;
}

interface MonthFee {
  month: StatementMonth;
  fee: Bani;
  base: Bani;
  net: Bani;
  coveredDays: number;
  idleDays: number;
  billableDays: number;
}

/** One unit's fee for the days it is covered in one month, after its stops. */
function monthFee(
  policy: IdlePolicy,
  month: StatementMonth,
  covered: Span,
  fee: Bani,
  idle: readonly StatementIdlePeriod[],
): MonthFee {
  const { days } = month;
  const coveredDays = length(covered);
  const idleDays = unionLength(idle.flatMap((p) => intersect(span(p.range), covered) ?? []));
  const billableDays = coveredDays - idleDays;
  const base = roundDiv(fee * BigInt(coveredDays), BigInt(days));
  const net = applyPolicy(policy, { fee, base, days, billableDays, idleDays });
  return { month, fee, base, net, coveredDays, idleDays, billableDays };
}

const feeMonth = (f: MonthFee): FeeMonth => ({
  month: toIso(f.month.span.start),
  daysInMonth: f.month.days,
  coveredDays: f.coveredDays,
  idleDays: f.idleDays,
  billableDays: f.billableDays,
  monthlyFeeBani: f.fee.toString(),
  baseFeeBani: f.base.toString(),
  netBani: f.net.toString(),
});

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
