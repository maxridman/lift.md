import type { LucideIcon, LucideProps } from "lucide-react";
import { cn } from "../lib/cn";

/** Lucide icon wrapper. Decorative unless `label` is given. */
export interface IconProps extends Omit<LucideProps, "size" | "ref"> {
  icon: LucideIcon;
  size?: "xs" | "sm" | "md" | "lg";
  label?: string;
}

const sizes = { xs: "size-3.5", sm: "size-4", md: "size-5", lg: "size-6" } as const;

export function Icon({ icon: Glyph, size = "sm", label, className, ...props }: IconProps) {
  return (
    <Glyph
      data-slot="icon"
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      focusable="false"
      strokeWidth={1.75}
      className={cn("shrink-0", sizes[size], className)}
      {...props}
    />
  );
}
