import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import type { ReactNode } from "react";
import { isPreviewEnabled } from "@/platform/preview/preview";

/**
 * Second guard behind pageExtensions (ADR-030): never serve preview without the flag.
 * Preview-only strings live in messages/preview/ and are added here, so they never
 * reach the production message bundle.
 */
export default async function PreviewLayout({ children }: { children: ReactNode }) {
  if (!isPreviewEnabled(process.env)) notFound();
  const locale = await getLocale();
  const [base, preview] = await Promise.all([
    getMessages(),
    import(`../../../../messages/preview/${locale}.json`) as Promise<{ default: object }>,
  ]);
  return (
    <NextIntlClientProvider messages={{ ...base, ...preview.default }}>
      {children}
    </NextIntlClientProvider>
  );
}
