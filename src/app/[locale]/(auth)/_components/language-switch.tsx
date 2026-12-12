"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { localeNames, locales, type Locale } from "@/i18n/routing";
import { Button } from "@/ui";

/**
 * Language choice on the sign-in, forgot and set-password pages, where there
 * is no user menu yet. Keeps the query, so a set-password link's token survives.
 */
export function LanguageSwitch() {
  const t = useTranslations("auth");
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <nav aria-label={t("language")} className="flex gap-1">
      {locales.map((l) => (
        <Button
          key={l}
          variant={l === locale ? "secondary" : "ghost"}
          size="sm"
          lang={l}
          aria-current={l === locale ? "true" : undefined}
          disabled={pending}
          onClick={() =>
            startTransition(() =>
              router.replace(
                {
                  pathname,
                  query: Object.fromEntries(new URLSearchParams(window.location.search)),
                },
                { locale: l, scroll: false },
              ),
            )
          }
        >
          {localeNames[l]}
        </Button>
      ))}
    </nav>
  );
}
