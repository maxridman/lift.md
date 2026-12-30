import { roundDiv, toDecimalLei } from "@/platform/money";

const MILLION = 1_000_000n;
const TENTH_OF_MILLION = MILLION / 10n;
/** Up to this many lei, round to this step: "18 thousand", not "18 120". */
const STEPS: readonly (readonly [below: bigint, step: bigint])[] = [
  [1_000n, 1n],
  [10_000n, 10n],
  [100_000n, 500n],
  [MILLION, 1_000n],
];

const digits = (lei: bigint): string => {
  if (lei < MILLION) return String(lei);
  const tenths = lei / TENTH_OF_MILLION;
  const rest = tenths % 10n;
  return `${tenths / 10n}${rest ? `.${rest}` : ""} million`;
};

/**
 * An amount for the voice (ADR-123), pure: the round one a person would say on
 * the phone, with the exact one beside it for whoever asks. Rounded here, not
 * by the model: "about 18000 (exact: 18120.40)". A round amount stays alone.
 */
export function spokenLei(bani: bigint): string {
  const size = bani < 0n ? -bani : bani;
  const step = STEPS.find(([below]) => size < below * 100n)?.[1] ?? TENTH_OF_MILLION;
  if (size > 0n && size < 100n) return `less than 1 (exact: ${toDecimalLei(bani)})`;
  const lei = roundDiv(size, step * 100n) * step;
  const said = `${bani < 0n && lei > 0n ? "-" : ""}${digits(lei)}`;
  return lei * 100n === size ? said : `about ${said} (exact: ${toDecimalLei(bani)})`;
}
