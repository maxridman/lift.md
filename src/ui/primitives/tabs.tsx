"use client";
/* Adapted from TailAdmin free v2.5.2 (MIT) tabs.tsx. */
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export interface TabItem<V extends string = string> {
  value: V;
  label: ReactNode;
  count?: number;
  content?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<V extends string = string> {
  items: readonly TabItem<V>[];
  value?: V;
  defaultValue?: V;
  onValueChange?: (value: V) => void;
  className?: string;
  /** Render panels (default) or only the tab strip, e.g. when content is routed. */
  panels?: boolean;
  /** Names the tabs for on-screen guides (ADR-105): `<guideId>.<value>`. */
  guideId?: string;
}

export function Tabs<V extends string = string>({
  items,
  value,
  defaultValue,
  onValueChange,
  className,
  panels = true,
  guideId,
}: TabsProps<V>) {
  return (
    <TabsPrimitive.Root
      value={value}
      defaultValue={defaultValue ?? items[0]?.value}
      onValueChange={(v) => onValueChange?.(v as V)}
      className={cn("flex flex-col gap-4", className)}
    >
      <TabsPrimitive.List
        data-slot="tabs-list"
        className="relative flex [scrollbar-width:none] gap-1 overflow-x-auto border-b border-border"
      >
        {items.map((it) => (
          <TabsPrimitive.Tab
            key={it.value}
            value={it.value}
            disabled={it.disabled}
            data-guide={guideId ? `${guideId}.${it.value}` : undefined}
            className={cn(
              "inline-flex h-control-md shrink-0 items-center gap-2 px-3 text-nav whitespace-nowrap text-text-muted outline-none",
              "hover:text-text data-active:font-semibold data-active:text-text data-disabled:opacity-50 max-md:h-touch",
            )}
          >
            {it.label}
            {it.count !== undefined ? (
              <span className="rounded-full bg-surface-muted px-1.5 text-secondary text-text-muted numeric">
                {it.count}
              </span>
            ) : null}
          </TabsPrimitive.Tab>
        ))}
        <TabsPrimitive.Indicator className="absolute bottom-0 left-(--active-tab-left) h-0.5 w-(--active-tab-width) bg-primary transition-all duration-(--duration-base)" />
      </TabsPrimitive.List>
      {panels
        ? items.map((it) => (
            <TabsPrimitive.Panel key={it.value} value={it.value} className="outline-none">
              {it.content}
            </TabsPrimitive.Panel>
          ))
        : null}
    </TabsPrimitive.Root>
  );
}
