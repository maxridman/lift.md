"use client";
/*
 * Search-as-you-type picker on base-ui Combobox: the options come from the
 * server (`load`, debounced), and picking one calls `onSelect` (it fills
 * other fields; the combobox holds no form value). Free text stays possible:
 * nothing is picked until the user chooses an option.
 */
import { Combobox } from "@base-ui/react/combobox";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "../lib/cn";
import { controlBase, controlHeight } from "../primitives/control";
import { Spinner } from "../primitives/spinner";

export interface SearchComboboxOption {
  key: string;
  label: string;
  /** Secondary text on the right (e.g. an IDNO). */
  hint?: string;
  /** Extra content under the label (e.g. a status badge). */
  detail?: ReactNode;
}

export interface SearchComboboxProps<T> {
  /** Loads the options for a query; called after `debounceMs` once `minLength` is reached. */
  load: (query: string) => Promise<readonly T[]>;
  toOption: (item: T) => SearchComboboxOption;
  onSelect: (item: T) => void;
  minLength?: number;
  debounceMs?: number;
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  disabled?: boolean;
}

type State = "idle" | "loading" | "ready" | "error";

export function SearchCombobox<T>({
  load,
  toOption,
  onSelect,
  minLength = 2,
  debounceMs = 300,
  placeholder,
  id,
  disabled,
  ...aria
}: SearchComboboxProps<T>) {
  const t = useTranslations("ui.searchCombobox");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<readonly T[]>([]);
  const [state, setState] = useState<State>("idle");
  const [selected, setSelected] = useState<T | null>(null);
  // Picking an option writes its label into the input: that is not a new search.
  const picked = useRef<string | null>(null);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  }, [load]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < minLength || q === picked.current) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      loader.current(q).then(
        (found) => {
          if (cancelled) return;
          setItems(found);
          setState("ready");
        },
        () => {
          if (cancelled) return;
          setItems([]);
          setState("error");
        },
      );
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, minLength, debounceMs]);

  const type = (value: string) => {
    picked.current = null;
    setQuery(value);
    const searching = value.trim().length >= minLength;
    setState(searching ? "loading" : "idle");
    if (!searching) setItems([]);
  };

  const status =
    state === "loading"
      ? t("loading")
      : state === "error"
        ? t("failed")
        : state === "ready" && items.length === 0
          ? t("empty")
          : state === "idle" && query.trim().length > 0 && query.trim().length < minLength
            ? t("minLength", { count: minLength })
            : null;

  return (
    <Combobox.Root<T>
      items={items as T[]}
      filter={null}
      value={selected}
      inputValue={query}
      onInputValueChange={type}
      onValueChange={(item) => {
        setSelected(item);
        if (item === null) return;
        const label = toOption(item).label;
        picked.current = label.trim();
        setQuery(label);
        setState("idle");
        onSelect(item);
      }}
      itemToStringLabel={(item) => toOption(item).label}
      isItemEqualToValue={(a, b) => toOption(a).key === toOption(b).key}
      disabled={disabled}
    >
      <div className="relative w-full">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-subtle"
        />
        <Combobox.Input
          id={id}
          placeholder={placeholder}
          aria-label={aria["aria-label"]}
          aria-describedby={aria["aria-describedby"]}
          autoComplete="off"
          className={cn(controlBase, controlHeight.md, "ps-9 pe-9")}
        />
        {state === "loading" ? (
          <span className="absolute end-3 top-1/2 flex -translate-y-1/2">
            <Spinner className="text-text-subtle" />
          </span>
        ) : null}
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="z-50 outline-none">
          <Combobox.Popup className="max-h-80 w-(--anchor-width) overflow-y-auto rounded-md border border-border bg-surface-raised p-1 shadow-overlay outline-none">
            {status ? (
              <div role="status" className="px-2 py-3 text-center text-body text-text-muted">
                {status}
              </div>
            ) : null}
            <Combobox.List>
              {(item: T) => {
                const o = toOption(item);
                return (
                  <Combobox.Item
                    key={o.key}
                    value={item}
                    className="flex cursor-default flex-col gap-0.5 rounded-sm px-2 py-1.5 text-body text-text outline-none select-none data-highlighted:bg-surface-hover max-md:min-h-touch"
                  >
                    <span className="flex items-center gap-2">
                      <span className="flex-1 truncate">{o.label}</span>
                      {o.hint ? (
                        <span className="text-secondary text-text-muted numeric">{o.hint}</span>
                      ) : null}
                    </span>
                    {o.detail ? (
                      <span className="text-secondary text-text-muted">{o.detail}</span>
                    ) : null}
                  </Combobox.Item>
                );
              }}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
