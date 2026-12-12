import { getTranslations, setRequestLocale } from "next-intl/server";

import { serverEnv } from "@/platform/env";
import { safeNextPath } from "@/platform/http";

import { LoginForm } from "../_components/login-form";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.login" });
  return { title: t("title") };
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { next } = await searchParams;
  const target = safeNextPath(typeof next === "string" ? next : undefined, `/${locale}`);
  return <LoginForm next={target} servicePhone={serverEnv().SERVICE_PHONE ?? null} />;
}
