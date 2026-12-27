import { setRequestLocale } from "next-intl/server";

import { FilesPage, type FilesSearchParams } from "../_lib";

export const dynamic = "force-dynamic";

/** Shared Files: folders shared by their rights (M9, ADR-070). */
export default async function SharedFilesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<FilesSearchParams>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <FilesPage space="shared" params={await searchParams} />;
}
