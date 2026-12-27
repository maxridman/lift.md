"use client";
/*
 * Adapted from TailAdmin free v2.5.2 (MIT) dialog.tsx and sheet.tsx.
 * Dialog (centred modal) and Drawer (side or bottom sheet) share base-ui Dialog.
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { IconButton } from "./button";

const backdropCls =
  "fixed inset-0 z-40 bg-overlay data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0";

interface OverlayBaseProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  trigger?: ReactNode;
  children?: ReactNode;
  /** Return false to keep the overlay open (e.g. unsaved changes). */
  onBeforeClose?: () => boolean;
  className?: string;
}

function useCloseGuard(onOpenChange?: (o: boolean) => void, onBeforeClose?: () => boolean) {
  return (next: boolean) => {
    if (!next && onBeforeClose && !onBeforeClose()) return;
    onOpenChange?.(next);
  };
}

function Header({ title, description }: { title: ReactNode; description?: ReactNode }) {
  const t = useTranslations("ui");
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border px-card py-4">
      <div className="flex min-w-0 flex-col gap-1">
        <DialogPrimitive.Title className="text-section-title text-text">
          {title}
        </DialogPrimitive.Title>
        {description ? (
          <DialogPrimitive.Description className="text-body text-text-muted">
            {description}
          </DialogPrimitive.Description>
        ) : null}
      </div>
      <DialogPrimitive.Close render={<IconButton label={t("close")} size="sm" />}>
        <X />
      </DialogPrimitive.Close>
    </div>
  );
}

const dialogSizes = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl" } as const;

export interface DialogProps extends OverlayBaseProps {
  size?: keyof typeof dialogSizes;
  /** A click outside doesn't close it: it shows something that can't be shown again. */
  keepOnOutsideClick?: boolean;
}

export function Dialog({
  open,
  defaultOpen,
  onOpenChange,
  title,
  description,
  footer,
  trigger,
  children,
  size = "md",
  onBeforeClose,
  keepOnOutsideClick = false,
  className,
}: DialogProps) {
  return (
    <DialogPrimitive.Root
      open={open}
      defaultOpen={defaultOpen}
      disablePointerDismissal={keepOnOutsideClick}
      onOpenChange={useCloseGuard(onOpenChange, onBeforeClose)}
    >
      {trigger ? <DialogPrimitive.Trigger render={trigger as React.ReactElement} /> : null}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className={backdropCls} />
        <DialogPrimitive.Popup
          data-slot="dialog"
          className={cn(
            "fixed top-1/2 left-1/2 z-50 flex max-h-overlay w-overlay -translate-x-1/2 -translate-y-1/2 flex-col",
            "rounded-lg border border-border bg-surface-raised shadow-overlay outline-none",
            "data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
            dialogSizes[size],
            className,
          )}
        >
          <Header title={title} description={description} />
          <div className="min-h-0 flex-1 overflow-y-auto px-card py-4 text-body text-text">
            {children}
          </div>
          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-card py-3">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const DialogClose = DialogPrimitive.Close;

export interface DrawerProps extends OverlayBaseProps {
  side?: "right" | "left" | "bottom";
  size?: "sm" | "md";
}

export function Drawer({
  open,
  defaultOpen,
  onOpenChange,
  title,
  description,
  footer,
  trigger,
  children,
  side = "right",
  size = "md",
  onBeforeClose,
  className,
}: DrawerProps) {
  return (
    <DialogPrimitive.Root
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={useCloseGuard(onOpenChange, onBeforeClose)}
    >
      {trigger ? <DialogPrimitive.Trigger render={trigger as React.ReactElement} /> : null}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className={backdropCls} />
        <DialogPrimitive.Popup
          data-slot="drawer"
          data-side={side}
          className={cn(
            "fixed z-50 flex flex-col bg-surface-raised shadow-overlay outline-none",
            side === "right"
              ? cn(
                  "inset-y-0 end-0 w-full border-s border-border data-closed:animate-out data-closed:slide-out-to-right data-open:animate-in data-open:slide-in-from-right",
                  size === "sm" ? "sm:max-w-drawer-sm" : "sm:max-w-drawer-md",
                )
              : side === "left"
                ? "inset-y-0 start-0 w-4/5 max-w-drawer-sm border-e border-border data-closed:animate-out data-closed:slide-out-to-left data-open:animate-in data-open:slide-in-from-left"
                : "inset-x-0 bottom-0 max-h-sheet rounded-t-lg border-t border-border data-closed:animate-out data-closed:slide-out-to-bottom data-open:animate-in data-open:slide-in-from-bottom",
            className,
          )}
        >
          <Header title={title} description={description} />
          <div className="min-h-0 flex-1 overflow-y-auto px-card py-4 text-body text-text">
            {children}
          </div>
          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-card py-3 pb-safe">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
