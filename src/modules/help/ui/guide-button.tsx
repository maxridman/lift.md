"use client";

import { MousePointerClick } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/ui";

import type { HelpGuideView } from "../engine/guide";
import { useGuides } from "./guide-provider";

/** "Show me on screen" under a how-to that the CRM can play on the real window (ADR-105). */
export function GuideButton({ guide }: { guide: HelpGuideView }) {
  const t = useTranslations("help.guide");
  const guides = useGuides();
  if (!guides) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        size="sm"
        iconLeft={<MousePointerClick />}
        onClick={() => guides.start(guide)}
        data-testid={`guide-${guide.id}`}
      >
        {t("show")}
      </Button>
      <p className="text-secondary text-text-muted">{t("showHint")}</p>
    </div>
  );
}
