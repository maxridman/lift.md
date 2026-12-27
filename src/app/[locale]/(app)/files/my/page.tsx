import { setRequestLocale } from "next-intl/server";

import { FilesPage, type FilesSearchParams } from "../_lib";

export const dynamic = "force-dynamic";

/** My Files: the user's own folders; another person's with `?owner=` for the Global Admin (ADR-111). */
export default async function MyFilesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<FilesSearchParams>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <FilesPage space="private" params={await searchParams} />;
}
