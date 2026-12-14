"use client";
/*
 * Adapted from TailAdmin free-nextjs-admin-dashboard v2.5.2 (MIT), see
 * src/ui/LICENSE-tailadmin. Restyled with lift.md tokens; variants renamed per
 * docs/UI-COMPONENTS.md.
 */
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Spinner } from "./spinner";

const buttonClasses = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md border border-transparent font-medium whitespace-nowrap select-none " +
    "transition-colors duration-(--duration-fast) outline-none disabled:pointer-events-none disabled:opacity-50 " +
    "data-[loading=true]:cursor-progress [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-primary-solid text-on-primary hover:bg-primary-solid-hover",
        secondary:
          "border-border-strong bg-surface text-text hover:border-text-subtle hover:bg-surface-hover",
        ghost: "text-text-muted hover:bg-surface-hover hover:text-text",
        danger: "bg-danger-solid text-white hover:bg-danger-solid-hover",
        // Underlined so the link does not rely on colour alone (DESIGN-SYSTEM 2.1, ADR-050).
        link: "h-auto px-0 text-primary underline underline-offset-4 hover:decoration-2",
      },
      size: {
        sm: "h-control-sm px-3 text-label [&_svg]:size-4",
        md: "h-control-md px-4 text-body max-md:h-touch [&_svg]:size-4",
        lg: "h-control-lg px-5 text-body [&_svg]:size-5",
        icon: "size-control-md max-md:size-touch [&_svg]:size-4",
        "icon-sm": "size-control-sm [&_svg]:size-4",
      },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0" }],
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonClasses>;

/**
 * Button classes for links and form-post buttons that cannot use <Button>.
 * Merged through `cn` so a variant's border colour replaces the base
 * `border-transparent` (unmerged, the outline vanished on secondary links).
 */
export function buttonVariants(props?: Parameters<typeof buttonClasses>[0]): string {
  return cn(buttonClasses(props));
}

export interface ButtonProps extends ButtonPrimitive.Props, ButtonVariantProps {
  loading?: boolean;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
}

export function Button({
  className,
  variant,
  size,
  loading = false,
  disabled,
  iconLeft,
  iconRight,
  children,
  type,
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-loading={loading || undefined}
      type={type ?? "button"}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {loading ? <Spinner /> : iconLeft}
      {children}
      {iconRight}
    </ButtonPrimitive>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "iconLeft" | "iconRight" | "size"> {
  /** Accessible name; required because the button has no visible text. */
  label: string;
  size?: "sm" | "md";
}

export function IconButton({
  label,
  size = "md",
  variant = "ghost",
  children,
  ...props
}: IconButtonProps) {
  return (
    <Button
      aria-label={label}
      title={label}
      variant={variant}
      size={size === "sm" ? "icon-sm" : "icon"}
      {...props}
    >
      {children}
    </Button>
  );
}
