import { cn } from "../lib/cn";

export interface SkeletonProps {
  shape?: "line" | "block" | "circle";
  rows?: number;
  className?: string;
}

const shapes = {
  line: "h-3 w-full rounded-sm",
  block: "h-24 w-full rounded-md",
  circle: "size-8 rounded-full",
};

/** Loading placeholder. Hidden from assistive tech; pair with an aria-busy region. */
export function Skeleton({ shape = "line", rows = 1, className }: SkeletonProps) {
  const one = (k?: number) => (
    <div
      key={k}
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        "animate-pulse bg-surface-muted motion-reduce:animate-none",
        shapes[shape],
        className,
      )}
    />
  );
  if (rows <= 1) return one();
  return (
    <div className="flex flex-col gap-2">{Array.from({ length: rows }, (_, i) => one(i))}</div>
  );
}
