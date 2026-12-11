"use client";
import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge, type BadgeTone } from "../primitives/badge";
import { STATUS_MAP, type StatusDomain, type StatusOf } from "./status-map";

export interface StatusBadgeProps<D extends StatusDomain> {
  domain: D;
  status: StatusOf<D>;
  size?: "sm" | "md";
}

type Entry = { tone: BadgeTone; icon: LucideIcon };

export function StatusBadge<D extends StatusDomain>({ domain, status, size }: StatusBadgeProps<D>) {
  const t = useTranslations("status");
  const entry = (STATUS_MAP[domain] as Record<string, Entry>)[status];
  if (!entry) return <Badge size={size}>{status}</Badge>;
  const Glyph = entry.icon;
  return (
    <Badge tone={entry.tone} size={size} data-status={status}>
      <Glyph aria-hidden="true" />
      {t(`${domain}.${status}` as never)}
    </Badge>
  );
}
