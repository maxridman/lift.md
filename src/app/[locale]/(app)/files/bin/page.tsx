import { setRequestLocale } from "next-intl/server";

import { BinPage } from "../_lib";

export const dynamic = "force-dynamic";

/** The bin of Files (ADR-111): deleted folders and files, for 30 days. */
export default async function FilesBinPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <BinPage />;
}
