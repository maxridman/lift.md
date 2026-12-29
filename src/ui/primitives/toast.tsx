"use client";
/*
 * lift.md Toast on base-ui Toast. Mount <Toaster/> once (AppShell does);
 * call useToast().add({ tone, title, description }). Announced via aria-live.
 */
import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo } from "react";
import { cn } from "../lib/cn";

export type ToastTone = "info" | "success" | "warning" | "danger";

const toneBar: Record<ToastTone, string> = {
  info: "before:bg-info",
  success: "before:bg-success",
  warning: "before:bg-warning",
  danger: "before:bg-danger",
};

export interface ToastOptions {
  tone?: ToastTone;
  title: string;
  description?: string;
  timeout?: number;
}

export function useToast() {
  const { add, close } = ToastPrimitive.useToastManager();
  // The same object on every render, so it can be a dependency.
  return useMemo(
    () => ({
      add: ({ tone = "info", title, description, timeout }: ToastOptions) =>
        add({
          title,
          description,
          type: tone,
          timeout: timeout ?? (tone === "danger" ? 0 : 5000),
          priority: tone === "danger" ? "high" : "low",
        }),
      close,
    }),
    [add, close],
  );
}

function ToastList() {
  const { toasts, close } = ToastPrimitive.useToastManager();
  const t = useTranslations("ui");
  return toasts.map((toast) => (
    <ToastPrimitive.Root
      key={toast.id}
      toast={toast}
      data-slot="toast"
      className={cn(
        "relative flex w-full items-start gap-3 overflow-hidden rounded-md border border-border bg-surface-raised py-3 ps-4 pe-3 shadow-overlay",
        "before:absolute before:inset-y-0 before:start-0 before:w-1",
        toneBar[(toast.type as ToastTone | undefined) ?? "info"],
        "transition-opacity duration-(--duration-base) data-ending-style:opacity-0 data-starting-style:opacity-0",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <ToastPrimitive.Title className="text-body font-medium text-text" />
        <ToastPrimitive.Description className="text-secondary text-text-muted" />
      </div>
      {/* A plain button: Base UI's Toast.Close is aria-hidden until the
          viewport is hovered or focused while staying focusable, which axe
          reports as aria-hidden-focus. */}
      <button
        type="button"
        aria-label={t("close")}
        onClick={() => close(toast.id)}
        className="rounded-sm p-1 text-text-subtle hover:text-text"
      >
        <X className="size-4" aria-hidden />
      </button>
    </ToastPrimitive.Root>
  ));
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <ToastPrimitive.Provider limit={4}>
      {children}
      <ToastPrimitive.Portal>
        {/* Bottom-left on desktop and at the top on phones: never over a drawer's footer
            (right side, bottom), whose Save button a toast would otherwise block. */}
        <ToastPrimitive.Viewport className="fixed start-4 bottom-4 z-60 flex w-overlay max-w-sm flex-col gap-2 max-md:end-4 max-md:top-4 max-md:bottom-auto max-md:mx-auto">
          <ToastList />
        </ToastPrimitive.Viewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  );
}
