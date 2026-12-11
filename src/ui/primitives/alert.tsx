/* Adapted from TailAdmin free v2.5.2 (MIT) alert.tsx. */
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type AlertTone = "info" | "success" | "warning" | "danger";

const tones: Record<AlertTone, { cls: string; icon: LucideIcon }> = {
  info: { cls: "border-info/30 bg-info-subtle [&>svg]:text-info", icon: Info },
  success: { cls: "border-success/30 bg-success-subtle [&>svg]:text-success", icon: CircleCheck },
  warning: { cls: "border-warning/30 bg-warning-subtle [&>svg]:text-warning", icon: TriangleAlert },
  danger: { cls: "border-danger/30 bg-danger-subtle [&>svg]:text-danger", icon: CircleAlert },
};

export interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Alert({ tone = "info", title, children, action, className }: AlertProps) {
  const { cls, icon: Glyph } = tones[tone];
  return (
    <div
      data-slot="alert"
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-md border px-4 py-3", cls, className)}
    >
      <Glyph aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-body text-text">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className="text-text-muted">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
