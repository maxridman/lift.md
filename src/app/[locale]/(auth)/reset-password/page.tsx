import { getTranslations, setRequestLocale } from "next-intl/server";

import { PASSWORD_LINK_TOKEN } from "@/modules/identity";

import { ResetForm } from "../_components/reset-form";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.reset" });
  return { title: t("title") };
}

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { token } = await searchParams;
  const valid = typeof token === "string" && PASSWORD_LINK_TOKEN.test(token);
  return <ResetForm token={valid ? token : null} />;
}
