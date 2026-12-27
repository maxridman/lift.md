import { cookies } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";

import { linkCookieName, viewLink } from "@/modules/files";
import { PublicLink, type PublicLinkNotice } from "@/modules/files/ui/public-link";
import { getDb } from "@/platform/db";
import { BrandLogo } from "@/ui";
import { brand } from "@/ui/brand";

import { LanguageSwitch } from "../../(auth)/_components/language-switch";

export const dynamic = "force-dynamic";

const noticeSchema = z.enum(["wrong", "wait", "file", "failed"]);

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "files.public" });
  // Nothing about the file, and not the CRM's own name.
  return { title: { absolute: `${t("title")} · ${brand.appName}` }, description: null };
}

/**
 * /s/{token}: an external link, for someone without an account (ADR-111).
 * Asks for the password, then shows the file or folder. Outside the app
 * shell; proxy.ts lets it through without a session.
 */
export default async function PublicLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const { e, folder } = await searchParams;
  const view = await viewLink(getDb(), {
    token,
    cookie: (await cookies()).get(linkCookieName(token))?.value,
    folderId: z.uuid().safeParse(folder).data ?? null,
  });
  const notice: PublicLinkNotice | null = noticeSchema.safeParse(e).data ?? null;
  return (
    <main className="flex min-h-dvh flex-col items-center gap-6 p-page-x py-12">
      <BrandLogo size="lg" className="mb-2 text-center" />
      <PublicLink
        token={token}
        view={view.status === "open" ? { ...view, expiresAt: view.expiresAt.toISOString() } : view}
        notice={notice}
      />
      <LanguageSwitch />
    </main>
  );
}
