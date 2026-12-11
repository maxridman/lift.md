import { formatMoney } from "@/platform/money";
import { cn } from "../lib/cn";

export interface MoneyTextProps {
  bani: bigint | number;
  currency?: "MDL";
  signDisplay?: "auto" | "exceptZero";
  /** Colour negatives with the danger token (default true). */
  toneNegative?: boolean;
  className?: string;
}

/** `1 234,56 lei`: tabular, right-aligned by the caller's cell, same in every locale. */
export function MoneyText({
  bani,
  signDisplay = "auto",
  toneNegative = true,
  className,
}: MoneyTextProps) {
  const negative = typeof bani === "bigint" ? bani < 0n : bani < 0;
  return (
    <span
      data-slot="money"
      className={cn(
        "whitespace-nowrap numeric",
        negative && toneNegative && "text-danger",
        className,
      )}
    >
      {formatMoney(bani, { signDisplay })}
    </span>
  );
}
