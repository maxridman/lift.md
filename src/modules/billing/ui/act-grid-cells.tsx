"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ClipboardEvent, type KeyboardEvent, useId, useState } from "react";

import { addDays } from "@/platform/dates";
import { formatAmount } from "@/platform/money";
import {
  Button,
  cn,
  IconButton,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
} from "@/ui";

import { ACT_STOP_REASONS, type ActEditInput } from "../act-edits";
import { parsePastedAmounts, parseStopDays, stopLabel, type UnitRow } from "../act-edits-model";
import type { ActStop } from "../act-view";

export const lei = (bani: string) => formatAmount(BigInt(bani));

/** The inputs of a grid column, in the order they are shown, locked ones too. */
function column(cell: HTMLInputElement): HTMLInputElement[] {
  const grid = cell.closest("[data-act-grid]");
  if (!grid) return [cell];
  const name = cell.dataset.gridColumn ?? "";
  return [...grid.querySelectorAll<HTMLInputElement>("input[data-grid-column]")].filter(
    (input) => input.dataset.gridColumn === name,
  );
}

function move(cell: HTMLInputElement, step: 1 | -1) {
  const cells = column(cell).filter((input) => !input.disabled);
  const next = cells[cells.indexOf(cell) + step];
  if (next) {
    next.focus();
    next.select();
  } else cell.blur();
}

export type PasteColumn = (
  values: { rowKey: string; amountBani: string }[],
  skipped: number,
) => void;

export interface GridCellProps {
  /** Shown while not typing. */
  value: string;
  /** Enter and the arrows walk the cells with the same column name. */
  column: string;
  /** Which row this is, for a pasted column. */
  rowKey: string;
  label: string;
  /** Takes the typed text; false marks it wrong and keeps it. */
  onCommit: (text: string) => boolean;
  /** A pasted column: each amount with the row it lands on, and how many found no place. */
  onPasteColumn?: PasteColumn;
  /** Told under the cell when the typed text can't be used. */
  hint?: string;
  /** The value before the edit, shown under the cell. */
  was?: string | null;
  invalid?: boolean;
  disabled?: boolean;
  numeric?: boolean;
}

/** One cell typed into like a spreadsheet: Enter goes down, Escape takes the typing back. */
export function GridCell({
  value,
  column: name,
  rowKey,
  label,
  onCommit,
  onPasteColumn,
  hint,
  was,
  invalid,
  disabled,
  numeric = false,
}: GridCellProps) {
  const t = useTranslations("billing.actEdits");
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);

  const commit = () => {
    if (draft === null) return;
    if (draft !== value && !onCommit(draft)) return setWrong(true);
    setWrong(false);
    setDraft(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === "ArrowDown") {
      event.preventDefault();
      move(event.currentTarget, 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(event.currentTarget, -1);
    } else if (event.key === "Escape") {
      setDraft(null);
      setWrong(false);
    }
  };
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    if (!text.trimEnd().includes("\n")) return;
    // One value a cell: joined lines would read as one huge number.
    event.preventDefault();
    if (!onPasteColumn) return setWrong(true);
    const cells = column(event.currentTarget);
    const start = cells.indexOf(event.currentTarget);
    setDraft(null);
    const amounts = parsePastedAmounts(text);
    // A locked row takes its line and drops it, so the lines below stay in their rows.
    const landed = amounts.flatMap((amountBani, i) => {
      const cell = cells[start + i];
      const key = cell?.disabled ? undefined : cell?.dataset.rowKey;
      return key !== undefined && amountBani !== null ? [{ rowKey: key, amountBani }] : [];
    });
    onPasteColumn(landed, amounts.length - landed.length);
  };

  const changed = was !== undefined && was !== null;
  const hintId = useId();
  return (
    <span className="flex min-w-0 flex-col">
      <Input
        size="sm"
        inputMode={numeric ? "decimal" : undefined}
        autoComplete="off"
        aria-label={label}
        data-grid-column={name}
        data-row-key={rowKey}
        value={draft ?? value}
        invalid={wrong || invalid}
        aria-describedby={wrong ? hintId : undefined}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        className={cn(
          numeric && "text-end numeric",
          changed && !wrong && !invalid && "border-warning bg-warning-subtle font-semibold",
        )}
      />
      {wrong ? (
        <span id={hintId} className="text-secondary text-danger" role="alert">
          {hint ?? t("wrong")}
        </span>
      ) : null}
      {changed ? (
        <span className={cn("text-secondary text-text-muted", numeric && "text-end numeric")}>
          {t("was", { value: was })}
        </span>
      ) : null}
    </span>
  );
}

type StopEdit = Extract<ActEditInput, { kind: "stop_add" }>;

/** An elevator's stopped days: what is there, taking one off, and typing "12-16" to add. */
export function StopsCell({
  row,
  month,
  disabled,
  onAdd,
  onRemove,
  onDrop,
}: {
  row: UnitRow;
  month: string;
  disabled: boolean;
  onAdd: (stop: Pick<StopEdit, "from" | "lastDay" | "reason">) => void;
  onRemove: (stop: ActStop) => void;
  /** Takes back an edit: a stop typed in, or one taken off. */
  onDrop: (key: { addedId: string } | { removedStopId: string }) => void;
}) {
  const t = useTranslations("billing.actEdits");
  const reasons = useTranslations("servicing.idleReasons");
  const [days, setDays] = useState("");
  const [reason, setReason] = useState<StopEdit["reason"]>("breakdown");
  const [wrong, setWrong] = useState(false);
  const ends = (s: ActStop) => (s.until === null ? null : addDays(s.until, -1));
  const label = (s: ActStop) => stopLabel(s.from, ends(s), month);
  const shown = [
    ...row.stops.map(label),
    ...row.stopsAdded.map((s) => stopLabel(s.from, s.lastDay, month)),
  ];
  const edited = row.stopsAdded.length + row.stopsRemoved.length > 0;

  const add = () => {
    const parsed = parseStopDays(days, month);
    if (!parsed) return setWrong(true);
    onAdd({ ...parsed, reason });
    setDays("");
    setWrong(false);
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            aria-label={t("stops.label", {
              code: row.unit.code,
              days: shown.join(", ") || t("stops.none"),
            })}
            className={cn(
              "w-full justify-end font-normal numeric",
              edited && "border-warning bg-warning-subtle font-semibold",
            )}
          >
            {shown.length > 0 ? shown.join(", ") : t("stops.none")}
          </Button>
        }
      />
      <PopoverContent className="flex w-80 flex-col gap-3 p-4">
        <p className="font-semibold">{t("stops.title", { code: row.unit.code })}</p>
        <ul className="flex flex-col gap-1 empty:hidden">
          {row.stops.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2">
              <span className="numeric">{label(s)}</span>
              <IconButton
                label={t("stops.remove", { days: label(s) })}
                size="sm"
                variant="ghost"
                onClick={() => onRemove(s)}
              >
                <X />
              </IconButton>
            </li>
          ))}
          {row.stopsAdded.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2">
              <span className="font-semibold numeric">
                {stopLabel(s.from, s.lastDay, month)} · {reasons(s.reason)}
              </span>
              <IconButton
                label={t("stops.remove", { days: stopLabel(s.from, s.lastDay, month) })}
                size="sm"
                variant="ghost"
                onClick={() => onDrop({ addedId: s.id })}
              >
                <X />
              </IconButton>
            </li>
          ))}
          {row.stopsRemoved.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2">
              <s className="text-text-subtle numeric">{label(s)}</s>
              <Button size="sm" variant="ghost" onClick={() => onDrop({ removedStopId: s.id })}>
                {t("putBack")}
              </Button>
            </li>
          ))}
        </ul>
        {row.unit.overrideBani !== null || row.fee?.scope === "month" ? (
          <p className="text-secondary text-warning">{t("stops.byHand")}</p>
        ) : null}
        <div className="flex flex-col gap-2">
          <Input
            size="sm"
            autoFocus
            value={days}
            invalid={wrong}
            aria-label={t("stops.days")}
            placeholder={t("stops.placeholder")}
            onChange={(e) => setDays(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              add();
            }}
          />
          <p className={cn("text-secondary", wrong ? "text-danger" : "text-text-muted")}>
            {t(wrong ? "stops.wrong" : "stops.hint")}
          </p>
          <Select
            size="sm"
            aria-label={t("stops.reason")}
            value={reason}
            onChange={(value) => value && setReason(value)}
            options={ACT_STOP_REASONS.map((r) => ({ value: r, label: reasons(r) }))}
          />
          <Button size="sm" onClick={add}>
            {t("stops.add")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
