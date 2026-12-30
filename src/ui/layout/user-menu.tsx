"use client";
/* Adapted from TailAdmin free v2.5.2 (MIT) user-dropdown and theme-toggler. */
import { Languages, LogOut, Monitor, Moon, Rows3, Settings, Sun, User } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { localeNames, locales, type Locale } from "@/i18n/routing";
import type { Density, Theme } from "@/platform/prefs";
import { Avatar } from "../primitives/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../primitives/dropdown-menu";
import { usePreferences } from "./preferences-context";
import { useShell } from "./shell-context";

export interface ShellUser {
  name: string;
  /** Translated role label. */
  roleLabel: string;
  email?: string;
  /** The profile photo's address; initials without one. */
  image?: string;
}

const THEME_LABEL = { light: "themeLight", dark: "themeDark", system: "themeSystem" } as const;
const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const;
const isTheme = (v: string | undefined): v is Theme =>
  v !== undefined && Object.hasOwn(THEME_LABEL, v);

export function UserMenu({ user, onSignOut }: { user: ShellUser; onSignOut?: () => void }) {
  const t = useTranslations("shell.user");
  const { theme, setTheme } = useTheme();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  const { prefs, setDensity } = useShell();
  const save = usePreferences()?.save;
  const currentTheme: Theme = isTheme(theme) ? theme : "light";
  const ThemeGlyph = THEME_ICON[currentTheme];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-control-md items-center gap-2 rounded-md px-1.5 hover:bg-surface-hover data-popup-open:bg-surface-hover max-md:h-touch">
        <span aria-hidden="true">
          <Avatar name={user.name} src={user.image} size="md" />
        </span>
        {/* The accessible name comes from this text, so it matches what sighted users see. */}
        <span className="sr-only min-w-0 flex-col items-start text-start lg:not-sr-only lg:flex">
          <span className="max-w-40 truncate text-label text-text">{user.name}</span>
          <span className="max-w-40 truncate text-secondary text-text-muted">{user.roleLabel}</span>
        </span>
        <span className="sr-only">, {t("open")}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <div className="flex flex-col px-2 py-2">
          <span className="text-body font-medium text-text">{user.name}</span>
          {user.email ? (
            <span className="truncate text-secondary text-text-muted">{user.email}</span>
          ) : null}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/profile")}>
          <User />
          {t("profile")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled>
          <Settings />
          {t("settings")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* One row per setting with its current value; the choices open beside it (Max, 2026-12-14). */}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger value={t(THEME_LABEL[currentTheme])}>
            <ThemeGlyph />
            {t("theme")}
          </DropdownMenuSubTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={4} className="min-w-40">
            <DropdownMenuRadioGroup
              value={currentTheme}
              onValueChange={(v) => {
                setTheme(String(v));
                save?.({ kind: "theme", theme: String(v) as Theme });
              }}
            >
              <DropdownMenuRadioItem value="light" closeOnClick={false}>
                <Sun />
                {t("themeLight")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark" closeOnClick={false}>
                <Moon />
                {t("themeDark")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system" closeOnClick={false}>
                <Monitor />
                {t("themeSystem")}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger value={<span lang={locale}>{localeNames[locale]}</span>}>
            <Languages />
            {t("language")}
          </DropdownMenuSubTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={4} className="min-w-40">
            <DropdownMenuRadioGroup
              value={locale}
              onValueChange={(v) => {
                save?.({ kind: "locale", locale: v as Locale });
                startTransition(() =>
                  // Keep the query (table sort, filters, tab) so the same view reopens.
                  router.replace(
                    {
                      pathname,
                      query: Object.fromEntries(new URLSearchParams(window.location.search)),
                    },
                    { locale: v as Locale, scroll: false },
                  ),
                );
              }}
            >
              {locales.map((l) => (
                <DropdownMenuRadioItem key={l} value={l} lang={l}>
                  {localeNames[l]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger
            value={t(prefs.density === "compact" ? "densityCompact" : "densityComfortable")}
          >
            <Rows3 />
            {t("density")}
          </DropdownMenuSubTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={4} className="min-w-40">
            <DropdownMenuRadioGroup
              value={prefs.density}
              onValueChange={(v) => setDensity(v as Density)}
            >
              <DropdownMenuRadioItem value="comfortable" closeOnClick={false}>
                {t("densityComfortable")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="compact" closeOnClick={false}>
                {t("densityCompact")}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenuSub>
        {onSignOut ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onSignOut}>
              <LogOut />
              {t("signOut")}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
