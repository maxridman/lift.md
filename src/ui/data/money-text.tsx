import { formatMoney, formatMoneyCompact } from "@/platform/money";
import { cn } from "../lib/cn";

export interface MoneyTextProps {
  bani: bigint | number;
  currency?: "MDL";
  signDisplay?: "auto" | "exceptZero";
  /** Colour negatives with the danger token (default true). */
  toneNegative?: boolean;
  /** "783k lei" for dense summaries; the exact amount shows on hover. */
  compact?: boolean;
  className?: string;
}

/** `1 234,56 lei`: tabular, right-aligned by the caller's cell, same in every locale. */
export function MoneyText({
  bani,
  signDisplay = "auto",
  toneNegative = true,
  compact = false,
  className,
}: MoneyTextProps) {
  const negative = typeof bani === "bigint" ? bani < 0n : bani < 0;
  const full = formatMoney(bani, { signDisplay });
  return (
    <span
      data-slot="money"
      title={compact ? full : undefined}
      className={cn(
        "whitespace-nowrap numeric",
        negative && toneNegative && "text-danger",
        className,
      )}
    >
      {compact ? formatMoneyCompact(bani, { signDisplay }) : full}
    </span>
  );
}
