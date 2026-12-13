import { setRequestLocale } from "next-intl/server";

import { FilesPage } from "../_lib";

export const dynamic = "force-dynamic";

/** My Files: the user's own folders, seen by no one else (M9, ADR-070). */
export default async function MyFilesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ folder?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { folder } = await searchParams;
  return <FilesPage space="private" folder={folder} />;
}
