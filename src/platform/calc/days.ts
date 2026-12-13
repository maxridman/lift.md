/** A civil date "YYYY-MM-DD". */
export type IsoDate = string;
/** Half-open [from, to); `to: null` is open-ended. */
export interface DateRange {
  from: IsoDate;
  to: IsoDate | null;
}

/**
 * Pure calendar arithmetic shared by the engines (billing, payroll).
 * Calendar days as integers (days since 1970-01-01), with no Date object
 * and no time zone: billing days are civil dates (Howard Hinnant's
 * days_from_civil). A range [from, to) becomes [start, end) in day numbers;
 * an open end is +Infinity.
 */
const ISO = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

export function dayNumber(date: IsoDate): number {
  const match = ISO.exec(date);
  if (!match) throw new RangeError(`bad date ${JSON.stringify(date)}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) {
    throw new RangeError(`bad date ${JSON.stringify(date)}`);
  }
  return fromCivil(y, m, d);
}

export function fromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function toIso(dayNo: number): IsoDate {
  const z = dayNo + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export interface Span {
  start: number;
  end: number;
}

export function span(range: DateRange): Span {
  return {
    start: dayNumber(range.from),
    end: range.to === null ? Number.POSITIVE_INFINITY : dayNumber(range.to),
  };
}

export function intersect(a: Span, b: Span): Span | null {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return start < end ? { start, end } : null;
}

export const length = (s: Span) => s.end - s.start;

/** Days covered by the union of spans (overlaps counted once). */
export function unionLength(spans: readonly Span[]): number {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let total = 0;
  let cursor = Number.NEGATIVE_INFINITY;
  for (const s of sorted) {
    const start = Math.max(s.start, cursor);
    if (s.end > start) {
      total += s.end - start;
      cursor = s.end;
    }
  }
  return total;
}
