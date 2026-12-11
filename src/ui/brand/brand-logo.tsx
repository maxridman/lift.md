import { cn } from "@/ui/lib/cn";

import { brand } from "./brand";

type BrandLogoProps = {
  /** `full` shows the word mark; `mark` the square monogram for the collapsed sidebar. */
  variant?: "full" | "mark";
  className?: string;
};

/** Temporary text logo until the final identity arrives (ADR-031). */
export function BrandLogo({ variant = "full", className }: BrandLogoProps) {
  if (variant === "mark") {
    return (
      <span
        aria-label={brand.appName}
        className={cn(
          "inline-flex size-control-md items-center justify-center rounded-md bg-primary-solid text-body font-semibold text-on-primary",
          className,
        )}
      >
        l
      </span>
    );
  }
  return (
    <span className={cn("text-section-title font-semibold tracking-tight text-text", className)}>
      lift<span className="text-primary">.md</span>
    </span>
  );
}
