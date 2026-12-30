"use client";

import { Bug, CircleHelp, Languages, LayoutDashboard, Lightbulb, LogOut, User } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { type Locale, localeNames, locales } from "@/i18n/routing";
import { suggestHref } from "@/modules/help/ui/help-tabs";
import { setOwnLocaleAction } from "@/modules/identity/preference-actions";
import { forgetPush } from "@/modules/notifications/ui/push-browser";
import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/ui";

/**
 * The account menu on the field home (Max 2026-12-19: a technician had no
 * profile or language there): profile, Help and Suggest an Improvement
 * (ADR-100: the phone has no Help tab, so the menu opens the phone's article
 * and the request form with this window filled in), language, the full CRM
 * for office roles, sign out. The field home has no shell, so this stands in for its
 * user menu.
 */
export function FieldAccountMenu({
  name,
  image,
  fullCrm,
  help = false,
  suggest = false,
}: {
  name: string;
  image?: string;
  fullCrm: boolean;
  help?: boolean;
  suggest?: boolean;
}) {
  const t = useTranslations("shell.user");
  const tf = useTranslations("field");
  const th = useTranslations("help");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();

  const changeLocale = (next: Locale) => {
    // Saved to the profile, so the bot and the next sign-in follow it too.
    void setOwnLocaleAction({ locale: next }).catch(() => undefined);
    startTransition(() =>
      router.replace(
        { pathname, query: Object.fromEntries(new URLSearchParams(window.location.search)) },
        { locale: next, scroll: false },
      ),
    );
  };
  const signOut = async () => {
    await forgetPush();
    await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" }).catch(
      () => undefined,
    );
    window.location.assign(`/${locale}/login`);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("open")}
        className="flex size-touch items-center justify-center rounded-md hover:bg-surface-hover data-popup-open:bg-surface-hover"
      >
        <Avatar name={name} src={image} size="md" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="px-2 py-2 text-body font-medium text-text">{name}</div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/profile")}>
          <User />
          {t("profile")}
        </DropdownMenuItem>
        {help ? (
          <DropdownMenuItem onClick={() => router.push("/help/phone")}>
            <CircleHelp />
            {th("tabHelp")}
          </DropdownMenuItem>
        ) : null}
        {suggest ? (
          <DropdownMenuItem onClick={() => router.push(suggestHref("/m", tf("homeSubtitle")))}>
            <Lightbulb />
            {th("suggest")}
          </DropdownMenuItem>
        ) : null}
        {suggest ? (
          <DropdownMenuItem
            onClick={() => router.push(suggestHref("/m", tf("homeSubtitle"), "bug"))}
          >
            <Bug />
            {th("reportBug")}
          </DropdownMenuItem>
        ) : null}
        {fullCrm ? (
          <DropdownMenuItem onClick={() => router.push("/")}>
            <LayoutDashboard />
            {tf("fullCrm")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={locale} onValueChange={(v) => changeLocale(v as Locale)}>
          <DropdownMenuLabel>
            <span className="flex items-center gap-2">
              <Languages aria-hidden className="size-4" />
              {t("language")}
            </span>
          </DropdownMenuLabel>
          {locales.map((l) => (
            <DropdownMenuRadioItem key={l} value={l} lang={l}>
              {localeNames[l]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOut />
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
