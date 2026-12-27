"use client";

import { CircleHelp } from "lucide-react";
import { useTranslations } from "next-intl";

import { IconButton } from "@/ui";

import { setHelpTab } from "./help-param";

/** Windows that show `HelpButton` in their header instead of the tabs above it (ADR-111: Files only). */
const WITH_BUTTON = ["/files"];

export const hasHelpButton = (pathname: string): boolean =>
  WITH_BUTTON.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** Opens the window's help, for a window without the Help tab. */
export function HelpButton() {
  const t = useTranslations("help");
  return (
    <IconButton data-help-button label={t("tabHelp")} onClick={() => setHelpTab(true)}>
      <CircleHelp />
    </IconButton>
  );
}
