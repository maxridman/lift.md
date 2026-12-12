import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { ScanStateScreen } from "@/modules/register/ui/field-elevator-screen";
import { serverEnv } from "@/platform/env";

const STATES = ["replaced", "unknown", "forbidden"] as const;

/** What a sticker scan shows when it opens no elevator. Shows no elevator data. */
export default async function ScanStatePage({
  params,
}: {
  params: Promise<{ locale: string; state: string }>;
}) {
  const { locale, state } = await params;
  setRequestLocale(locale);
  const found = STATES.find((s) => s === state);
  if (!found) notFound();
  return <ScanStateScreen state={found} phone={serverEnv().SERVICE_PHONE ?? null} />;
}
