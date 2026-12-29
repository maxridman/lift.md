"use client";

import { ChevronDown, ChevronRight, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { memo } from "react";

import { parseMoney } from "@/platform/money";
import { Alert, Badge, Button, Checkbox, cn, IconButton, Input, Select } from "@/ui";

import type { ActEditInput } from "../act-edits";
import {
  currentPrice,
  dropEdit,
  type FeeScope,
  gridRow,
  setActTotal,
  setNumber,
  setPrice,
  setType,
  stoppedDays,
  type UnitRow,
} from "../act-edits-model";
import type { ActView } from "../service/act-edits";
import { GridCell, lei, StopsCell, type PasteColumn } from "./act-grid-cells";
import type { ActEntry } from "./use-act-edits";

export const newEditId = () => crypto.randomUUID();
export type ChangeEdits = (id: string, next: (edits: ActEditInput[]) => ActEditInput[]) => void;
type BuildingType = UnitRow["type"];

/** One layout for the head, the acts and their elevators; an act without edits is one line. */
export const GRID =
  "grid grid-cols-[1.25rem_minmax(9rem,1fr)_minmax(7rem,9rem)_10rem_4.25rem_minmax(5.5rem,6rem)_minmax(8rem,10.5rem)_minmax(8rem,9rem)_2rem] items-start gap-2 px-4";

export interface ActRowProps {
  view: ActView;
  entry: ActEntry;
  client: string;
  /** Its address, when the contract has an act for each of several (ADR-115). */
  address: string | null;
  month: string;
  open: boolean;
  selected: boolean;
  checked: boolean;
  onToggle: (id: string) => void;
  onSelect: (id: string, selected: boolean) => void;
  onCheck: (id: string, checked: boolean) => void;
  onChange: ChangeEdits;
  onComment: (id: string, comment: string) => void;
  onPasteColumn: PasteColumn;
  /** Being sent: what is typed now would not go along. */
  sending: boolean;
  onRecall: (id: string) => void;
  onAddElevator: (id: string) => void;
  onRemoveElevator: (id: string, contractUnitId: string) => void;
  onDelete: (id: string) => void;
}

/** One act: its own cells, and its elevators when it is open. */
export const ActRow = memo(function ActRow(props: ActRowProps) {
  const { view, entry, address, month, open, onChange } = props;
  // Two acts of one contract differ only by address: a screen reader hears it too.
  const client = [props.client, address].filter(Boolean).join(", ");
  const t = useTranslations("billing.actEdits");
  const id = view.statementId;
  const { act } = view;
  // Its draft was deleted meanwhile: only taking the edits back is left.
  if (!act) return <LostAct {...props} />;
  const number = [act.number, address].filter(Boolean).join(", ");
  const row = gridRow(act, entry.edits);
  const waits = entry.set?.status === "sent" || props.sending;
  // Nothing else can change on an act that is to be deleted.
  const locked = waits || row.deletion !== undefined;
  const net = entry.set && entry.set.status !== "returned" ? entry.set.netBani : act.netBani;
  const Fold = open ? ChevronDown : ChevronRight;

  const commitTotal = (text: string) => {
    const bani = parseMoney(text);
    if (bani === null || bani < 0n) return false;
    const next = setActTotal(act, view.lines, entry.edits, String(bani), newEditId, month);
    if (!next) return false;
    onChange(id, () => next);
    return true;
  };

  return (
    <div
      // Hundreds of open acts: the browser lays out only those on the screen.
      className="border-t border-border [contain-intrinsic-size:auto_3rem] [content-visibility:auto]"
      data-guide="act-edits.act"
    >
      <div className={cn(GRID, "py-2", open && "bg-surface-muted")}>
        <span className="flex h-control-sm items-center">
          <Checkbox
            aria-label={t("select", { number })}
            checked={props.selected}
            onCheckedChange={(value) => props.onSelect(id, value)}
          />
        </span>
        <span className="flex min-w-0 items-start gap-1">
          <IconButton
            size="sm"
            variant="ghost"
            label={t(open ? "fold" : "unfold", { number })}
            aria-expanded={open}
            onClick={() => props.onToggle(id)}
          >
            <Fold />
          </IconButton>
          <button
            type="button"
            // Two lines of a long name are as high as the cells beside it.
            className="-my-0.5 flex min-h-9 min-w-0 items-center text-start font-semibold"
            title={client}
            onClick={() => props.onToggle(id)}
          >
            <span className={cn("leading-tight", row.deletion && "line-through")} title={client}>
              <span className={address ? "line-clamp-1" : "line-clamp-2"}>{props.client}</span>
              {address ? (
                <span className="line-clamp-1 text-secondary font-normal text-text-muted">
                  {address}
                </span>
              ) : null}
            </span>
          </button>
        </span>
        <GridCell
          value={row.number}
          column="number"
          rowKey={id}
          label={t("cells.number", { client })}
          disabled={locked}
          was={row.numberEdited ? act.number : null}
          onCommit={(text) => {
            if (text.trim() === "") return false;
            onChange(id, (edits) => setNumber(act, edits, text, newEditId));
            return true;
          }}
        />
        <TypeCell
          value={row.type}
          edited={row.typeEdited}
          label={t("cells.type", { client })}
          disabled={locked}
          onChange={(type) => onChange(id, (edits) => setType(act, edits, type, newEditId))}
        />
        <span className="pt-1.5 text-end numeric">
          {row.elevators === row.elevatorsBefore && row.added.length === 0 ? (
            row.elevators
          ) : (
            <>
              <s className="text-text-subtle">{row.elevatorsBefore}</s> <b>{row.elevators}</b>
            </>
          )}
        </span>
        <span className="pt-1.5 text-end text-text-muted numeric">
          {t("days", { count: stoppedDays(act, row, view.lines, month) })}
        </span>
        <GridCell
          value={lei(net)}
          column="total"
          rowKey={id}
          numeric
          label={t("cells.total", { client })}
          hint={t("wrongTotal")}
          disabled={locked || act.units.length === 0}
          was={net === act.netBani ? null : lei(act.netBani)}
          onCommit={commitTotal}
        />
        <ActStatus {...props} />
        {locked ? null : (
          <IconButton
            size="sm"
            variant="ghost"
            label={t("deleteAct", { number })}
            onClick={() => props.onDelete(id)}
            data-guide="act-edits.delete"
          >
            <Trash2 />
          </IconButton>
        )}
      </div>
      {entry.problem ? <Problem entry={entry} view={view} /> : null}
      {open ? (
        <>
          {row.units.map((u) => (
            <UnitCells key={u.unit.contractUnitId} {...props} row={u} locked={locked} />
          ))}
          {row.added.map((a) => (
            <AddedUnit key={a.id} edit={a} {...props} locked={locked} month={month} />
          ))}
          <div className="flex flex-wrap items-center gap-2 border-t border-border py-2 ps-14 pe-4">
            <Button
              size="sm"
              variant="ghost"
              iconLeft={<Plus />}
              disabled={locked}
              onClick={() => props.onAddElevator(id)}
            >
              {t("addElevator")}
            </Button>
            <span className="w-full max-w-xl md:ms-auto">
              <Input
                size="sm"
                aria-label={t("comment")}
                placeholder={t("comment")}
                maxLength={500}
                disabled={waits || entry.edits.length === 0}
                value={entry.comment}
                onChange={(e) => props.onComment(id, e.target.value)}
              />
            </span>
          </div>
        </>
      ) : null}
    </div>
  );
});

function TypeCell({
  value,
  edited,
  label,
  disabled,
  onChange,
}: {
  value: BuildingType | null;
  edited: boolean;
  label: string;
  disabled: boolean;
  onChange: (type: BuildingType) => void;
}) {
  const t = useTranslations("billing.actEdits");
  return (
    <Select
      size="sm"
      aria-label={label}
      value={value}
      placeholder={t("types.mixed")}
      disabled={disabled}
      onChange={(type) => type && onChange(type)}
      className={cn(edited && "border-warning bg-warning-subtle font-semibold")}
      options={(["commercial", "residential"] as const).map((type) => ({
        value: type,
        label: t(`types.${type}`),
      }))}
    />
  );
}

/** Where the act stands, with the one thing to do next. */
function ActStatus({ view, entry, checked, onCheck, onChange, onRecall }: ActRowProps) {
  const t = useTranslations("billing.actEdits");
  const id = view.statementId;
  const { set } = entry;
  if (entry.unsaved && !entry.problem) {
    return <span className="pt-1.5 text-text-muted">{t("status.saving")}</span>;
  }
  if (set?.status === "sent") {
    return (
      <span className="flex flex-col items-start gap-1 pt-1">
        <Badge tone="info">{t("status.sent")}</Badge>
        {entry.edits.some((e) => e.kind === "act_delete") ? (
          <span className="text-secondary text-danger">{t("status.deleted")}</span>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => onRecall(id)}>
          {t("recall")}
        </Button>
      </span>
    );
  }
  if (set?.status === "returned") {
    return (
      <span className="flex flex-col items-start gap-1 pt-1">
        <Badge tone="danger">{t("status.returned")}</Badge>
        <span className="text-secondary text-text-muted">{set.decisionNote}</span>
        <span className="flex flex-wrap gap-1">
          <Button size="sm" variant="secondary" onClick={() => onChange(id, (e) => [...e])}>
            {t("takeUp")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onCheck(id, true)}>
            {t("leaveAsIs")}
          </Button>
        </span>
      </span>
    );
  }
  const deletion = entry.edits.find((e) => e.kind === "act_delete");
  if (deletion) {
    return (
      <span className="flex flex-col items-start gap-1 pt-1">
        <Badge tone="danger">{t("status.deleted")}</Badge>
        <span className="line-clamp-2 text-secondary text-text-muted" title={deletion.reason}>
          {deletion.reason}
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(id, () => [])}>
          {t("putBack")}
        </Button>
      </span>
    );
  }
  if (entry.edits.length > 0) {
    return (
      <span className="flex flex-col items-start gap-1 pt-1">
        <Badge tone="warning">{t("status.edited", { count: entry.edits.length })}</Badge>
        {set ? (
          <span className="text-secondary text-text-muted numeric">
            {t("withVat", { total: lei(set.totalBani) })}
          </span>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          iconLeft={<RotateCcw />}
          onClick={() => onChange(id, () => [])}
        >
          {t("undoAll")}
        </Button>
      </span>
    );
  }
  return (
    <span className="flex h-control-sm items-center">
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => onCheck(id, value)}
        label={t(checked ? "status.checked" : "status.unchecked")}
        aria-label={t("cells.checked", { number: view.act?.number ?? "" })}
      />
    </span>
  );
}

function Problem({ entry, view }: { entry: ActEntry; view: ActView }) {
  const t = useTranslations("billing.actEdits");
  const problems = useTranslations("problems");
  const { code, editId } = entry.problem!;
  const edit = entry.edits.find((e) => e.id === editId);
  const units = view.act?.units ?? [];
  const unit =
    edit && "contractUnitId" in edit
      ? units.find((u) => u.contractUnitId === edit.contractUnitId)
      : edit && "elevatorId" in edit
        ? units.find((u) => u.elevatorId === edit.elevatorId)
        : undefined;
  return (
    <div className="px-4 pb-2">
      <Alert tone="danger" title={t("notSaved")}>
        {unit ? `${unit.code}: ` : ""}
        {problems.has(code) ? problems(code) : problems("internal")}
      </Alert>
    </div>
  );
}

function UnitCells({
  view,
  entry,
  month,
  row,
  locked,
  onChange,
  onPasteColumn,
  onRemoveElevator,
}: ActRowProps & { row: UnitRow; locked: boolean }) {
  const t = useTranslations("billing.actEdits");
  const id = view.statementId;
  const act = view.act!;
  const { unit } = row;
  const line = view.lines.find((l) => l.contractUnitId === unit.contractUnitId);
  const off = row.removed !== undefined;
  // What the draft bills for it, while no edit makes that number old.
  const untouched = !row.fee && row.stopsAdded.length + row.stopsRemoved.length === 0;
  const change = (next: (edits: ActEditInput[]) => ActEditInput[]) => onChange(id, next);
  const wrong = entry.problem !== null && entry.problem.editId === row.fee?.id && !!row.fee;
  const price = (text: string) => {
    const bani = parseMoney(text);
    if (bani === null || bani < 0n) return false;
    change((edits) => setPrice(act, edits, unit.contractUnitId, String(bani), newEditId));
    return true;
  };
  return (
    <div className={cn(GRID, "border-t border-border py-1.5")}>
      <span />
      <span className={cn("col-span-2 min-w-0 truncate ps-9 pt-1.5", off && "line-through")}>
        <span className="font-medium numeric">{unit.code}</span>{" "}
        <span className="text-text-muted" title={unit.address}>
          {unit.address}
        </span>
      </span>
      <TypeCell
        value={row.type}
        edited={row.typeEdited}
        label={t("cells.type", { client: unit.address })}
        disabled={locked || off}
        onChange={(type) =>
          change((edits) => setType(act, edits, type, newEditId, unit.buildingId))
        }
      />
      <span />
      <StopsCell
        row={row}
        month={month}
        disabled={locked || off}
        onAdd={(stop) =>
          change((edits) => [
            // Typed again from the same day: the new days replace the old ones.
            ...edits.filter(
              (e) =>
                e.kind !== "stop_add" || e.elevatorId !== unit.elevatorId || e.from !== stop.from,
            ),
            { id: newEditId(), kind: "stop_add", elevatorId: unit.elevatorId, ...stop },
          ])
        }
        onRemove={(stop) =>
          change((edits) => [
            ...edits,
            { id: newEditId(), kind: "stop_remove", idlePeriodId: stop.id },
          ])
        }
        onDrop={(key) =>
          change((edits) =>
            edits.filter((e) =>
              "addedId" in key
                ? e.id !== key.addedId
                : e.kind !== "stop_remove" || e.idlePeriodId !== key.removedStopId,
            ),
          )
        }
      />
      <span className="flex flex-col gap-1">
        <GridCell
          value={lei(row.priceBani)}
          column="price"
          rowKey={`${id}|${unit.contractUnitId}`}
          numeric
          label={t("cells.price", { code: unit.code })}
          disabled={locked || off}
          invalid={wrong}
          was={row.fee ? lei(currentPrice(unit)) : null}
          onCommit={price}
          onPasteColumn={onPasteColumn}
        />
        {act.quarterly ? (
          <span className="text-end text-secondary text-text-muted">{t("perQuarter")}</span>
        ) : row.fee ? (
          <Select<FeeScope>
            size="sm"
            aria-label={t("scope.label", { code: unit.code })}
            value={row.fee.scope}
            disabled={locked}
            onChange={(scope) =>
              scope &&
              change((edits) =>
                setPrice(act, edits, unit.contractUnitId, row.priceBani, newEditId, scope),
              )
            }
            options={(["onward", "month"] as const).map((s) => ({
              value: s,
              label: t(`scope.${s}`),
            }))}
          />
        ) : null}
      </span>
      {off ? (
        <span className="col-span-2 flex flex-col items-start gap-1 pt-1.5">
          <Badge tone="danger">{t("removed")}</Badge>
          <Button
            size="sm"
            variant="ghost"
            disabled={locked}
            onClick={() => change((edits) => dropEdit(edits, row.removed!.id))}
          >
            {t("putBack")}
          </Button>
        </span>
      ) : (
        <>
          <span className="pt-1.5 text-secondary text-text-muted numeric">
            {line && untouched && line.netBani !== row.priceBani ? (
              <span className="block">{t("onAct", { amount: lei(line.netBani) })}</span>
            ) : null}
            {unit.overrideBani !== null && !row.fee ? (
              <span className="block">{t("byHand")}</span>
            ) : null}
          </span>
          <IconButton
            size="sm"
            variant="ghost"
            label={t("removeElevator", { code: unit.code })}
            disabled={locked}
            onClick={() => onRemoveElevator(id, unit.contractUnitId)}
          >
            <Trash2 />
          </IconButton>
        </>
      )}
    </div>
  );
}

function AddedUnit({
  edit,
  view,
  entry,
  locked,
  onChange,
}: ActRowProps & { edit: Extract<ActEditInput, { kind: "unit_add" }>; locked: boolean }) {
  const t = useTranslations("billing.actEdits");
  const saved = entry.set?.edits.find((e) => e.edit.id === edit.id);
  const id = view.statementId;
  return (
    <div className={cn(GRID, "border-t border-border py-1.5")}>
      <span />
      <span className="col-span-2 min-w-0 truncate ps-9 pt-1.5">
        <span className="font-medium numeric">
          {edit.newElevator
            ? t("newElevator", { registrationNo: edit.newElevator.registrationNo ?? "" })
            : saved?.label}
        </span>{" "}
        <span className="text-text-muted">{saved?.address}</span>
        {saved?.old.contractNumber ? (
          <span className="block text-secondary text-text-muted">
            {t("movedFrom", { number: saved.old.contractNumber })}
          </span>
        ) : null}
      </span>
      <span className="pt-1.5">
        <Badge tone="success">{t("added")}</Badge>
      </span>
      <span />
      <span />
      <span className="flex flex-col gap-1">
        <GridCell
          value={lei(edit.feeBani)}
          column="price"
          rowKey={`${id}|${edit.id}`}
          numeric
          label={t("cells.price", { code: saved?.label ?? "" })}
          disabled={locked}
          onCommit={(text) => {
            const bani = parseMoney(text);
            if (bani === null || bani < 0n) return false;
            onChange(id, (edits) =>
              edits.map((e) => (e.id === edit.id ? { ...edit, feeBani: String(bani) } : e)),
            );
            return true;
          }}
        />
        {view.act?.quarterly ? (
          <span className="text-end text-secondary text-text-muted">{t("perMonth")}</span>
        ) : null}
      </span>
      <span />
      <IconButton
        size="sm"
        variant="ghost"
        label={t("dropAdded")}
        disabled={locked}
        onClick={() => onChange(id, (edits) => dropEdit(edits, edit.id))}
      >
        <Trash2 />
      </IconButton>
    </div>
  );
}

function LostAct({ view, entry, client, onChange, onRecall }: ActRowProps) {
  const t = useTranslations("billing.actEdits");
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3">
      <b>{client}</b>
      <span className="text-text-muted">{t("draftDeleted")}</span>
      {entry.set?.status === "draft" ? (
        <Button size="sm" variant="secondary" onClick={() => onChange(view.statementId, () => [])}>
          {t("undoAll")}
        </Button>
      ) : entry.set?.status === "sent" ? (
        <Button size="sm" variant="secondary" onClick={() => onRecall(view.statementId)}>
          {t("recall")}
        </Button>
      ) : null}
    </div>
  );
}
