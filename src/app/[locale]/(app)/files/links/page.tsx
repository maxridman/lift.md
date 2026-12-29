import { setRequestLocale } from "next-intl/server";

import { LinksPage } from "../_lib";

export const dynamic = "force-dynamic";

/** My Links (ADR-111): links to files for people outside the company. */
export default async function FilesLinksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LinksPage />;
}
