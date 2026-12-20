import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { newId } from "@/platform/ids";

import { firstFilesSpace } from "./_lib";

export const dynamic = "force-dynamic";

/** The menu's "Files" link: opens My Files, or Shared Files for someone without own storage. */
export default async function FilesHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  const href = actor ? firstFilesSpace(actor) : undefined;
  if (!href) notFound();
  return redirect({ href, locale });
}
