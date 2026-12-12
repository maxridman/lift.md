/** Moldovan IDNO (13 digits, check digit with weights 7, 3, 1). */
export function normalizeIdno(raw: string): string {
  return raw.replace(/\s+/g, "");
}

export type IdnoCheck = "ok" | "check_digit_mismatch" | "invalid";

const IDNO_WEIGHTS = [7, 3, 1] as const;

export function checkIdno(raw: string): IdnoCheck {
  const idno = normalizeIdno(raw);
  if (!/^[0-9]{13}$/.test(idno)) return "invalid";
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(idno[i]) * IDNO_WEIGHTS[i % 3]!;
  return sum % 10 === Number(idno[12]) ? "ok" : "check_digit_mismatch";
}
