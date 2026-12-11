"use client";
/* Adapted from TailAdmin free v2.5.2 (MIT). Restyled with tokens. */
import { Input as InputPrimitive } from "@base-ui/react/input";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";
import { controlBase, controlHeight, type ControlSize } from "./control";

export interface InputProps extends Omit<ComponentProps<"input">, "size" | "prefix"> {
  size?: ControlSize;
  invalid?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
}

export function Input({ className, size = "md", invalid, prefix, suffix, ...props }: InputProps) {
  const input = (
    <InputPrimitive
      data-slot="input"
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={cn(
        controlBase,
        controlHeight[size],
        prefix ? "ps-9" : undefined,
        suffix ? "pe-12" : undefined,
        className,
      )}
      {...props}
    />
  );
  if (!prefix && !suffix) return input;
  return (
    <div data-slot="input-group" className="relative flex w-full items-center">
      {prefix ? (
        <span className="pointer-events-none absolute start-3 flex text-text-subtle [&_svg]:size-4">
          {prefix}
        </span>
      ) : null}
      {input}
      {suffix ? (
        <span className="pointer-events-none absolute end-3 flex text-secondary text-text-muted">
          {suffix}
        </span>
      ) : null}
    </div>
  );
}

export interface TextareaProps extends ComponentProps<"textarea"> {
  invalid?: boolean;
}

export function Textarea({ className, invalid, rows = 4, ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      rows={rows}
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={cn(controlBase, "min-h-20 py-2", className)}
      {...props}
    />
  );
}
