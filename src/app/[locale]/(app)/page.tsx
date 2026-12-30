import { headers } from "next/headers";
import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";

import { StartPage } from "./_home/start-page";

export const dynamic = "force-dynamic";

/**
 * Home: field roles (technicians, installers) go to the phone field home
 * (Max 2026-12-19) and management to /overview (M7); everyone else gets the
 * start page of their work here (ADR-117).
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  // The layout sends anyone without a session to sign in.
  if (actor?.kind !== "user") return null;
  if (actor.field) redirect({ href: "/m", locale });
  if (can(actor, "reporting.overview.read")) redirect({ href: "/overview", locale });
  return <StartPage actor={actor} locale={locale} />;
}
