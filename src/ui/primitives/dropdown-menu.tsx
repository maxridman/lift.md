"use client";
/* Adapted from TailAdmin free v2.5.2 (MIT) dropdown.tsx. Restyled with tokens. */
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export const DropdownMenu = MenuPrimitive.Root;
export const DropdownMenuTrigger = MenuPrimitive.Trigger;
export const DropdownMenuGroup = MenuPrimitive.Group;
export const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;
/** A menu inside a menu: one row that opens its own list (theme, language). */
export const DropdownMenuSub = MenuPrimitive.SubmenuRoot;

export function DropdownMenuContent({
  className,
  side = "bottom",
  align = "end",
  sideOffset = 6,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<MenuPrimitive.Positioner.Props, "side" | "align" | "sideOffset">) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        side={side}
        align={align}
        sideOffset={sideOffset}
        className="z-50 outline-none"
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            "flex max-h-(--available-height) min-w-48 flex-col overflow-y-auto rounded-md border border-border bg-surface-raised p-1 shadow-overlay outline-none",
            "origin-(--transform-origin) data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
            className,
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

const itemCls =
  "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-body text-text outline-none select-none " +
  "data-highlighted:bg-surface-hover data-disabled:pointer-events-none data-disabled:opacity-50 max-md:min-h-touch " +
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-text-muted";

export function DropdownMenuItem({
  className,
  tone = "default",
  ...props
}: MenuPrimitive.Item.Props & { tone?: "default" | "danger" }) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(itemCls, tone === "danger" && "text-danger [&_svg]:text-danger", className)}
      {...props}
    />
  );
}

/** A menu entry that navigates; pass the app's `Link` through `render`. */
export function DropdownMenuLinkItem({ className, ...props }: MenuPrimitive.LinkItem.Props) {
  return (
    <MenuPrimitive.LinkItem
      data-slot="dropdown-menu-link-item"
      className={cn(itemCls, "cursor-pointer", className)}
      {...props}
    />
  );
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: MenuPrimitive.RadioItem.Props) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(itemCls, "pe-8", className)}
      {...props}
    >
      {children}
      <MenuPrimitive.RadioItemIndicator className="absolute end-2 flex">
        <Check className="text-primary" />
      </MenuPrimitive.RadioItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: MenuPrimitive.CheckboxItem.Props) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(itemCls, "pe-8", className)}
      {...props}
    >
      {children}
      <MenuPrimitive.CheckboxItemIndicator className="absolute end-2 flex">
        <Check className="text-primary" />
      </MenuPrimitive.CheckboxItemIndicator>
    </MenuPrimitive.CheckboxItem>
  );
}

export function DropdownMenuLabel({ className, ...props }: MenuPrimitive.GroupLabel.Props) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      className={cn("px-2 py-1.5 text-secondary text-text-subtle", className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({ className, ...props }: MenuPrimitive.Separator.Props) {
  return (
    <MenuPrimitive.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />
  );
}

/**
 * The row that opens a submenu. `value` shows the current choice at the end of
 * the row, so the menu stays one line per setting. It opens on click, Enter or
 * the arrow key, not on hover: passing over it on the way to the next row
 * shouldn't pop a list open, and hover's pointer guard could swallow the click.
 */
export function DropdownMenuSubTrigger({
  className,
  children,
  value,
  openOnHover = false,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props & { value?: ReactNode }) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      openOnHover={openOnHover}
      className={cn(itemCls, "data-popup-open:bg-surface-hover", className)}
      {...props}
    >
      {children}
      <span className="ms-auto flex items-center gap-1 ps-3 text-secondary text-text-muted">
        {value}
        <ChevronRight aria-hidden />
      </span>
    </MenuPrimitive.SubmenuTrigger>
  );
}
