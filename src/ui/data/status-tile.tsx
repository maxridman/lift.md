import { CircleCheck, CircleX, PauseCircle, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Icon } from "../primitives/icon";

export type StatusTileState = "in_service" | "out_broken" | "out_other";

const STATE: Record<StatusTileState, { cls: string; icon: LucideIcon }> = {
  in_service: {
    cls: "border-success/40 bg-success-subtle text-success hover:border-success",
    icon: CircleCheck,
  },
  out_broken: {
    cls: "border-danger-solid bg-danger-solid text-white hover:bg-danger-solid-hover",
    icon: CircleX,
  },
  out_other: {
    cls: "border-stationary-solid bg-stationary-solid text-on-stationary-solid hover:brightness-95",
    icon: PauseCircle,
  },
};

export interface StatusTileProps {
  state: StatusTileState;
  /** Short code on the first line, e.g. "BO 1234 P 2". */
  title: string;
  /** Second line, e.g. the entrance. */
  subtitle?: string;
  /** Right of the second line, e.g. "6 d" stopped. */
  aside?: string;
  /** Small marker on the corner, e.g. for an unconfirmed report. */
  marker?: ReactNode;
  /**
   * State and details for screen readers, read after the visible text (the
   * colour is never the only signal; the name starts with the visible code).
   */
  label: string;
  onClick?: () => void;
  className?: string;
}

/** A coloured tile for one item on a status board (Elevator Board, ADR-077). */
export function StatusTile({
  state,
  title,
  subtitle,
  aside,
  marker,
  label,
  onClick,
  className,
}: StatusTileProps) {
  const { cls, icon } = STATE[state];
  return (
    <button
      type="button"
      data-slot="status-tile"
      data-state={state}
      onClick={onClick}
      className={cn(
        "relative flex h-16 w-28 flex-col justify-between rounded-md border p-2 text-left",
        "transition-colors duration-(--duration-fast)",
        cls,
        className,
      )}
    >
      <span className="flex items-center justify-between gap-1 text-secondary font-semibold numeric">
        <span className="truncate">{title}</span>
        <Icon icon={icon} size="xs" />
      </span>
      <span className="flex items-end justify-between gap-1 text-secondary">
        <span className="truncate">{subtitle}</span>
        {aside ? <span className="shrink-0 font-semibold numeric">{aside}</span> : null}
      </span>
      <span className="sr-only">, {label}</span>
      {marker ? <span className="absolute -top-2 -right-2">{marker}</span> : null}
    </button>
  );
}
