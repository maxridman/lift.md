"use client";
/*
 * Edits MDL and emits integer bani (bigint). Never uses floats: parsing goes
 * through platform/money. Shows "1 234,56" when not focused.
 */
import { CURRENCY_SUFFIX, formatAmount, parseMoney } from "@/platform/money";
import { useState, type ComponentProps } from "react";
import { Input } from "../primitives/input";

export interface MoneyInputProps extends Omit<
  ComponentProps<typeof Input>,
  "value" | "defaultValue" | "onChange" | "type" | "suffix"
> {
  value: bigint | null;
  onChange: (bani: bigint | null) => void;
  /** Called with the raw text when it can't be parsed, so the form can show an error. */
  onInvalidText?: (text: string) => void;
  allowNegative?: boolean;
}

export function MoneyInput({
  value,
  onChange,
  onInvalidText,
  allowNegative = false,
  onBlur,
  onFocus,
  ...props
}: MoneyInputProps) {
  const [text, setText] = useState(value === null ? "" : formatAmount(value));
  const [focused, setFocused] = useState(false);
  const [syncedValue, setSyncedValue] = useState(value);
  // The value changed from outside (form reset): show it unless the user is typing.
  if (value !== syncedValue && !focused) {
    setSyncedValue(value);
    setText(value === null ? "" : formatAmount(value));
  }

  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      suffix={CURRENCY_SUFFIX}
      className="text-end numeric"
      value={text}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => {
        setFocused(false);
        const trimmed = text.trim();
        if (trimmed === "") {
          onChange(null);
        } else {
          const parsed = parseMoney(trimmed);
          if (parsed === null || (!allowNegative && parsed < 0n)) {
            onInvalidText?.(trimmed);
          } else {
            onChange(parsed);
            setText(formatAmount(parsed));
          }
        }
        onBlur?.(e);
      }}
      {...props}
    />
  );
}
