import { formatAmount } from "@/platform/money";
import { MoneyText } from "@/ui";

/** A tender amount: lei as everywhere else; another currency (rare on MTender) with its code. */
export function TenderValue({ bani, currency }: { bani: string | null; currency: string | null }) {
  if (bani === null) return <>—</>;
  if (!currency || currency === "MDL") return <MoneyText bani={BigInt(bani)} />;
  return (
    <span className="numeric">
      {formatAmount(BigInt(bani))} {currency}
    </span>
  );
}
