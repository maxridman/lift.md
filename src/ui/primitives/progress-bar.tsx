import { cn } from "../lib/cn";

/**
 * A determinate progress bar (`role="progressbar"`, 0 to 100): uploads and
 * long background jobs such as the state-register import. `label` names it
 * for screen readers; show the numbers in text next to it as well.
 */
export function ProgressBar({
  value,
  label,
  className,
}: {
  /** Done, from 0 to 1 (clamped). */
  value: number;
  label: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round((Number.isFinite(value) ? value : 0) * 100)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      data-slot="progress-bar"
      className={cn("h-2 overflow-hidden rounded-full bg-surface-muted", className)}
    >
      <div className="h-full bg-primary-solid transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  );
}
