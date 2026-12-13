import { setRequestLocale } from "next-intl/server";

import { FilesPage } from "../_lib";

export const dynamic = "force-dynamic";

/** Shared Files: folders shared by their rights (M9, ADR-070). */
export default async function SharedFilesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ folder?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { folder } = await searchParams;
  return <FilesPage space="shared" folder={folder} />;
}
