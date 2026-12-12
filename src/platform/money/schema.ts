import { z } from "zod";

/** Money arrives as integer bani (a bigint, a number, or a digit string from JSON). */
export const baniSchema = z
  .union([
    z.bigint().nonnegative().max(999_999_999_999_999n),
    z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    z.string().regex(/^[0-9]{1,15}$/),
  ])
  .transform((v) => BigInt(v));
