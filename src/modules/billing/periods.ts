import { formatMonth, type UiLocale } from "@/platform/dates";

/**
 * Calendar quarters (ADR-113). A contract billed by quarter gets its statement
 * with the quarter's last month; its `period_month` never moves. Months are
 * "YYYY-MM". Pure, safe for client components.
 */
const monthNo = (month: string) => Number(month.slice(5, 7));

/** March, June, September and December. */
export const closesQuarter = (month: string): boolean => monthNo(month) % 3 === 0;

/** The three months of the quarter that `month` is in, oldest first. */
export function quarterMonths(month: string): [string, string, string] {
  const first = monthNo(month) - ((monthNo(month) - 1) % 3);
  const name = (n: number) => `${month.slice(0, 4)}-${String(n).padStart(2, "0")}`;
  return [name(first), name(first + 1), name(first + 2)];
}

/** "Martie 2027", or for a quarter's statement "Ianuarie – martie 2027". */
export function periodLabel(month: string, quarterly: boolean, locale: UiLocale): string {
  const last = formatMonth(month, locale);
  if (!quarterly) return last;
  const [first] = quarterMonths(month);
  const firstName = formatMonth(first, locale).replace(/\s*\d{4}$/, "");
  // Only English writes months with a capital inside a phrase.
  return `${firstName} – ${locale === "en" ? last : last.charAt(0).toLowerCase() + last.slice(1)}`;
}
