/**
 * Shared class lists for form controls so Input, Textarea, Select and
 * DateInput look identical. Tokens only (see docs/DESIGN-SYSTEM.md).
 */
export const controlBase =
  "w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-body text-text " +
  "placeholder:text-text-subtle transition-colors duration-(--duration-fast) outline-none " +
  "hover:border-text-subtle focus-visible:border-primary " +
  "disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-text-subtle " +
  "aria-invalid:border-danger " +
  "max-md:text-input-touch";

export const controlHeight = {
  sm: "h-control-sm",
  md: "h-control-md max-md:h-touch",
  lg: "h-control-lg max-md:h-touch",
} as const;

export type ControlSize = keyof typeof controlHeight;
