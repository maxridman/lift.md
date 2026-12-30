"use client";
/*
 * Global search: Ctrl/Cmd+K or "/" opens it. M0 searches navigation only;
 * `onSearch` adds entity results (M1 wires the real search endpoint).
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { CornerDownLeft, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { cn } from "../lib/cn";
import type { FlatNavItem } from "./nav/nav";

export interface SearchResult {
  id: string;
  label: string;
  group: string;
  href: string;
  hint?: string;
}

export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function matchNav(items: readonly FlatNavItem[], query: string): SearchResult[] {
  const q = query.trim().toLocaleLowerCase();
  const pool = q ? items.filter((i) => i.label.toLocaleLowerCase().includes(q)) : items;
  return pool
    .slice(0, 8)
    .map((i) => ({ id: `nav:${i.id}`, label: i.label, group: i.group, href: i.href }));
}

export function GlobalSearch({
  navItems,
  onSearch,
}: {
  navItems: readonly FlatNavItem[];
  onSearch?: (query: string) => Promise<SearchResult[]>;
}) {
  const t = useTranslations("shell.search");
  const router = useRouter();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<SearchResult[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "/" && !isTypingTarget(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!onSearch || query.trim().length < 2) return;
    let cancelled = false;
    const id = setTimeout(() => {
      onSearch(query).then(
        (r) => !cancelled && setRemote(r),
        () => !cancelled && setRemote([]),
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [onSearch, query]);

  const results = useMemo(
    () => [...matchNav(navItems, query), ...(query.trim().length >= 2 ? remote : [])],
    [navItems, query, remote],
  );

  const go = (r: SearchResult | undefined) => {
    if (!r) return;
    setOpen(false);
    router.push(r.href);
  };

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      setRemote([]);
      setActive(0);
    }
  };

  let lastGroup = "";
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-control-md w-full max-w-sm items-center gap-2 rounded-md border border-border bg-surface-muted px-3 text-body text-text-subtle transition-colors hover:border-border-strong max-md:hidden"
      >
        <Search aria-hidden="true" className="size-4" />
        <span className="min-w-0 flex-1 truncate text-start">{t("placeholder")}</span>
        <kbd className="shrink-0 rounded-sm border border-border bg-surface px-1.5 text-secondary text-text-muted">
          Ctrl K
        </kbd>
      </button>
      <button
        type="button"
        aria-label={t("open")}
        onClick={() => setOpen(true)}
        className="flex size-touch items-center justify-center rounded-md text-text-muted hover:bg-surface-hover md:hidden"
      >
        <Search aria-hidden="true" className="size-5" />
      </button>
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-overlay" />
          <DialogPrimitive.Popup
            initialFocus={inputRef}
            className="fixed top-20 left-1/2 z-50 w-overlay max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-border bg-surface-raised shadow-overlay outline-none"
          >
            <DialogPrimitive.Title className="sr-only">{t("title")}</DialogPrimitive.Title>
            <div className="flex items-center gap-2 border-b border-border px-4">
              <Search aria-hidden="true" className="size-4 text-text-subtle" />
              <input
                ref={inputRef}
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls={listId}
                aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
                aria-autocomplete="list"
                aria-label={t("title")}
                value={query}
                placeholder={t("placeholder")}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((a) => Math.min(a + 1, results.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((a) => Math.max(a - 1, 0));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    go(results[active]);
                  }
                }}
                className="h-12 flex-1 bg-transparent text-body text-text outline-none placeholder:text-text-subtle focus-visible:outline-none max-md:text-input-touch"
              />
            </div>
            <ul
              id={listId}
              role="listbox"
              aria-label={t("results")}
              className="max-h-96 overflow-y-auto p-2"
            >
              {results.length === 0 ? (
                <li role="presentation" className="px-3 py-6 text-center text-body text-text-muted">
                  {t("empty")}
                </li>
              ) : (
                results.map((r, i) => {
                  const header = r.group !== lastGroup ? r.group : null;
                  lastGroup = r.group;
                  return (
                    <li key={r.id} role="presentation">
                      {header ? (
                        <p
                          role="presentation"
                          className="px-3 pt-2 pb-1 text-secondary text-text-subtle"
                        >
                          {header}
                        </p>
                      ) : null}
                      <div
                        id={`${listId}-${i}`}
                        role="option"
                        aria-selected={i === active}
                        tabIndex={-1}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => go(r)}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-body text-text",
                          i === active && "bg-surface-hover",
                        )}
                      >
                        <span className="flex-1 truncate">{r.label}</span>
                        {r.hint ? (
                          <span className="text-secondary text-text-muted">{r.hint}</span>
                        ) : null}
                        {i === active ? (
                          <CornerDownLeft
                            aria-hidden="true"
                            className="size-3.5 text-text-subtle"
                          />
                        ) : null}
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
