"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/ui";

/** Maintenance and Installation badges from contract kinds; a dash when neither. */
export function AgreementBadges({ kinds }: { kinds: readonly string[] }) {
  const t = useTranslations("register.agreement.types");
  const shown = [
    kinds.includes("servicing") ? ("maintenance" as const) : null,
    kinds.includes("installation") ? ("installation" as const) : null,
  ].filter((k) => k !== null);
  if (shown.length === 0) return <span className="text-text-subtle">—</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {shown.map((k) => (
        <Badge key={k} tone={k === "maintenance" ? "info" : "neutral"}>
          {t(k)}
        </Badge>
      ))}
    </span>
  );
}
