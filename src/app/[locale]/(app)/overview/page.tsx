import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";

import { StartPage } from "../_home/start-page";

export const dynamic = "force-dynamic";

/** Management's start page (reporting.overview.read; each block its own source permission). */
export default async function OverviewPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (actor?.kind !== "user" || !can(actor, "reporting.overview.read")) notFound();
  return <StartPage actor={actor} locale={locale} />;
}
