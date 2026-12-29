"use client";

import { Check, ChevronsDownUp, ChevronsUpDown, Pencil, Send, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatMonth, type UiLocale } from "@/platform/dates";
import { formatMoney } from "@/platform/money";
import {
  Alert,
  Button,
  callAction,
  Card,
  Checkbox,
  cn,
  ConfirmDialog,
  EmptyState,
  Input,
  PageHeader,
  Select,
  SortButton,
  Tabs,
  UnsavedChangesGuard,
  useActionRunner,
  useProblem,
  useToast,
} from "@/ui";

import { deleteAct, gridRow, percentOf, removeUnit, setPrice, setType } from "../act-edits-model";
import type { ActEditSetView, ActView } from "../service/act-edits";
import {
  AddElevatorDialog,
  type BulkChange,
  BulkDialog,
  type FindBuildings,
  type FindElevators,
  RemoveElevatorDialog,
} from "./act-edits-dialogs";
import type { PasteColumn } from "./act-grid-cells";
import { ActRow, GRID, newEditId } from "./act-grid-row";
import { type ActEntry, type SaveActEdits, useActEdits } from "./use-act-edits";
import { type ActColumn, useActSort } from "./use-act-sort";

const FILTERS = ["all", "unchecked", "edited", "sent", "returned"] as const;
/** The longest reason the server keeps. */
const REASON_LIMIT = 500;
type Filter = (typeof FILTERS)[number];

const COLUMNS: readonly { id: ActColumn; className?: string; align?: "end" }[] = [
  { id: "act", className: "ps-9" },
  { id: "number" },
  { id: "type" },
  { id: "elevators", className: "text-end", align: "end" },
  { id: "stops", className: "text-end", align: "end" },
  { id: "amount", className: "text-end", align: "end" },
  { id: "status" },
];

export interface ActEditsScreenProps {
  month: string;
  /** Months that are still open, newest first. */
  months: readonly string[];
  acts: readonly ActView[];
  /** Client names by id. */
  clients: Record<string, string>;
  /** What the search box starts with, from an act's page. */
  search?: string;
  actions: {
    save: SaveActEdits;
    send: (values: unknown) => Promise<ActionResult<{ sent: number }>>;
    recall: (values: unknown) => Promise<ActionResult<{ set: ActEditSetView }>>;
    check: (values: unknown) => Promise<ActionResult<{ checked: boolean }>>;
    findElevators: FindElevators;
    findBuildings: FindBuildings;
  };
}

/** Which tab an act belongs to, besides "all". */
function stateOf(view: ActView, entry: ActEntry, checked: boolean): Filter {
  if (entry.set?.status === "sent") return "sent";
  if (entry.set?.status === "returned" && !entry.unsaved) return "returned";
  if (entry.edits.length > 0) return "edited";
  return checked ? "all" : "unchecked";
}

/**
 * Every draft act of a month in one grid, edited like a spreadsheet (ADR-114).
 * Nothing here changes an act: edits are saved as typed and go to the Head of
 * Servicing for approval.
 */
export function ActEditsScreen({
  month,
  months,
  acts,
  clients,
  search = "",
  actions,
}: ActEditsScreenProps) {
  const t = useTranslations("billing.actEdits");
  const locale = useLocale() as UiLocale;
  const router = useRouter();
  const run = useActionRunner();
  const report = useProblem();
  const toast = useToast();
  const { entries, change, setComment, replace, flushAll, setsOf, refused } = useActEdits(
    acts,
    actions.save,
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState(search);
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(acts.filter((a) => a.set).map((a) => a.statementId)),
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  /** Ticks set here, until the server's list arrives. */
  const [ticks, setTicks] = useState<{ of: readonly ActView[]; byId: Record<string, boolean> }>({
    of: acts,
    byId: {},
  });
  const [bulk, setBulk] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  /** The acts someone asked to delete, until the reason is given. */
  const [deleting, setDeleting] = useState<readonly string[] | null>(null);
  const [removing, setRemoving] = useState<{ id: string; contractUnitId: string } | null>(null);
  /** The acts on their way to approval. */
  const [sending, setSending] = useState<ReadonlySet<string> | null>(null);

  const byId = useMemo(() => new Map(acts.map((a) => [a.statementId, a])), [acts]);
  const isChecked = (a: ActView) =>
    (ticks.of === acts ? ticks.byId[a.statementId] : undefined) ?? a.checked;
  const states = new Map(
    acts.map((a) => [a.statementId, stateOf(a, entries[a.statementId]!, isChecked(a))]),
  );
  const count = (f: Filter) =>
    f === "all" ? acts.length : [...states.values()].filter((s) => s === f).length;

  const needle = query.trim().toLowerCase();
  const matches = (a: ActView) =>
    needle === "" ||
    [
      clients[a.clientId] ?? "",
      a.act?.number ?? "",
      ...(a.act?.units ?? []).flatMap((u) => [u.code, u.address]),
    ].some((text) => text.toLowerCase().includes(needle));
  const { inOrder, by } = useActSort({
    acts,
    entries,
    clients,
    month,
    stateOf: (id) => states.get(id)!,
  });
  const visible = inOrder.filter(
    (a) => (filter === "all" || states.get(a.statementId) === filter) && matches(a),
  );
  const ticked = visible.filter((a) => selected.has(a.statementId));
  const drafts = (ticked.length > 0 ? ticked : visible).filter(
    (a) => states.get(a.statementId) === "edited",
  );

  const totals = acts.reduce(
    (sum, a) => {
      const set = entries[a.statementId]!.set;
      const before = BigInt(a.act?.netBani ?? "0");
      const pending = set && set.status !== "returned" ? BigInt(set.netBani) : before;
      const row = a.act && gridRow(a.act, entries[a.statementId]!.edits);
      return {
        elevators: sum.elevators + (row?.elevators ?? 0),
        before: sum.before + before,
        after: sum.after + pending,
      };
    },
    { elevators: 0, before: 0n, after: 0n },
  );

  const toggle = useCallback(
    (id: string) => setOpen((now) => (now.has(id) ? without(now, id) : new Set([...now, id]))),
    [],
  );
  const select = useCallback(
    (id: string, on: boolean) =>
      setSelected((now) => (on ? new Set([...now, id]) : without(now, id))),
    [],
  );

  const check = useCallback(
    async (ids: readonly string[], checked: boolean) => {
      const mark = (value: boolean) =>
        setTicks((now) => ({
          of: acts,
          byId: {
            ...(now.of === acts ? now.byId : {}),
            ...Object.fromEntries(ids.map((id) => [id, value])),
          },
        }));
      mark(checked);
      const result = await callAction(() => actions.check({ statementIds: ids, checked }));
      if (result.ok) {
        // A returned act that was looked at is settled: its old edits are left behind.
        if (checked) for (const id of ids) if (byId.get(id)?.set) replace(id, null);
        return;
      }
      mark(!checked);
      report(result.problem);
    },
    [acts, actions, byId, replace, report],
  );
  const checkOne = useCallback(
    (id: string, checked: boolean) => void check([id], checked),
    [check],
  );

  const recall = useCallback(
    async (id: string) => {
      const result = await callAction(() => actions.recall({ statementId: id }));
      if (result.ok) replace(id, result.data.set);
      else {
        report(result.problem);
        router.refresh();
      }
    },
    [actions, replace, report, router],
  );
  const recallOne = useCallback((id: string) => void recall(id), [recall]);

  const paste = useCallback<PasteColumn>(
    (values, skipped) => {
      for (const { rowKey, amountBani } of values) {
        const [id, unit] = rowKey.split("|") as [string, string];
        const act = byId.get(id)?.act;
        if (!act) continue;
        change(id, (edits) =>
          edits.some((e) => e.id === unit)
            ? edits.map((e) =>
                e.id === unit && e.kind === "unit_add" ? { ...e, feeBani: amountBani } : e,
              )
            : setPrice(act, edits, unit, amountBani, newEditId),
        );
      }
      toast.add({
        tone: skipped > 0 ? "warning" : "success",
        title: t("pasted", { count: values.length }),
        description: skipped > 0 ? t("pasteSkipped", { count: skipped }) : undefined,
      });
    },
    [byId, change, t, toast],
  );

  const remove = useCallback(
    (id: string, contractUnitId: string) => setRemoving({ id, contractUnitId }),
    [],
  );

  const askDelete = useCallback((id: string) => setDeleting([id]), []);
  const deletable = ticked.filter((a) => a.act && states.get(a.statementId) !== "sent");

  const applyBulk = (what: BulkChange): boolean => {
    if (what.kind === "percent" && percentOf("0", what.percent) === null) return false;
    // A quarter's prices are for three months: one monthly price doesn't fit them.
    const quarters = what.kind === "price" ? ticked.filter((a) => a.act?.quarterly).length : 0;
    for (const { statementId, act } of ticked) {
      if (!act || states.get(statementId) === "sent") continue;
      if (gridRow(act, entries[statementId]!.edits).deletion) continue;
      if (what.kind === "price" && act.quarterly) continue;
      change(statementId, (edits) => {
        if (what.kind === "type") return setType(act, edits, what.type, newEditId);
        return gridRow(act, edits).units.reduce(
          (sofar, row) =>
            setPrice(
              act,
              sofar,
              row.unit.contractUnitId,
              what.kind === "price" ? String(what.feeBani) : percentOf(row.priceBani, what.percent),
              newEditId,
            ),
          edits,
        );
      });
    }
    if (quarters > 0) {
      toast.add({ tone: "warning", title: t("quartersSkipped", { count: quarters }) });
    }
    setBulk(false);
    return true;
  };

  const send = async () => {
    const ids = drafts.map((a) => a.statementId);
    setSending(new Set(ids));
    try {
      if (!(await flushAll(ids))) {
        toast.add({ tone: "danger", title: t("sendUnsaved") });
        return;
      }
      await run(
        () => actions.send({ month, sets: setsOf(ids) }),
        ({ sent }) => t("sentToast", { count: sent }),
      );
      setSelected(new Set());
    } catch {
      // The runner showed why; the list may be behind.
      router.refresh();
    } finally {
      setSending(null);
    }
  };

  const openMonth = async (value: string) => {
    if (await flushAll()) router.push(`?month=${value}`);
    else toast.add({ tone: "danger", title: t("sendUnsaved") });
  };

  const allOpen = visible.length > 0 && visible.every((a) => open.has(a.statementId));
  const addingTo = adding === null ? undefined : byId.get(adding);
  const removingFrom = removing && byId.get(removing.id)?.act;
  const removingUnit = removingFrom?.units.find(
    (u) => u.contractUnitId === removing?.contractUnitId,
  );

  return (
    <div className="flex flex-col gap-section">
      <UnsavedChangesGuard when={refused} />
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <span className="w-48">
              <Select
                aria-label={t("month")}
                value={month}
                onChange={(value) => value && void openMonth(value)}
                options={months.map((m) => ({ value: m, label: formatMonth(m, locale) }))}
              />
            </span>
            <Button
              iconLeft={<Send />}
              loading={sending !== null}
              disabled={drafts.length === 0}
              onClick={() => void send()}
              data-guide="act-edits.send"
            >
              {t("send", { count: drafts.length })}
            </Button>
          </>
        }
      />
      {acts.some((a) => a.needsRegeneration) ? (
        <Alert tone="warning">{t("needsRegeneration")}</Alert>
      ) : null}
      <Card padding="none">
        <div className="flex flex-col gap-3 p-4">
          <Tabs
            panels={false}
            value={filter}
            onValueChange={setFilter}
            items={FILTERS.map((f) => ({ value: f, label: t(`filters.${f}`), count: count(f) }))}
          />
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full max-w-sm">
              <Input
                type="search"
                value={query}
                aria-label={t("search")}
                placeholder={t("search")}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <Button
              variant="secondary"
              iconLeft={allOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
              onClick={() =>
                setOpen(allOpen ? new Set() : new Set(visible.map((a) => a.statementId)))
              }
            >
              {t(allOpen ? "foldAll" : "unfoldAll")}
            </Button>
            <p className="ms-auto text-text-muted numeric" role="status">
              {t("totals", { acts: acts.length, elevators: totals.elevators })}{" "}
              {totals.before === totals.after ? (
                <b className="text-text">{formatMoney(totals.after)}</b>
              ) : (
                <>
                  <s>{formatMoney(totals.before)}</s>{" "}
                  <b className="text-text">{formatMoney(totals.after)}</b>
                </>
              )}
            </p>
          </div>
          {ticked.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface-muted p-2">
              <span className="px-2 font-medium">{t("ticked", { count: ticked.length })}</span>
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Check />}
                disabled={!ticked.some((a) => states.get(a.statementId) === "unchecked")}
                onClick={() =>
                  void check(
                    ticked
                      .filter((a) => states.get(a.statementId) === "unchecked")
                      .map((a) => a.statementId),
                    true,
                  ).then(() => setSelected(new Set()))
                }
              >
                {t("markChecked")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Pencil />}
                onClick={() => setBulk(true)}
              >
                {t("changeTicked")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Trash2 />}
                disabled={deletable.length === 0}
                onClick={() => setDeleting(deletable.map((a) => a.statementId))}
              >
                {t("deleteTicked")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                {t("untick")}
              </Button>
            </div>
          ) : null}
        </div>
        {visible.length === 0 ? (
          <EmptyState
            title={t(acts.length === 0 ? "empty" : "nothingFound")}
            description={acts.length === 0 ? t("emptyHint") : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-244" data-act-grid>
              <div
                className={cn(
                  GRID,
                  "items-center border-t border-border bg-surface-muted py-2 text-table-head text-text-muted",
                )}
              >
                <Checkbox
                  aria-label={t("tickAll")}
                  checked={ticked.length === visible.length}
                  indeterminate={ticked.length > 0 && ticked.length < visible.length}
                  onCheckedChange={(on) =>
                    setSelected(on ? new Set(visible.map((a) => a.statementId)) : new Set())
                  }
                />
                {COLUMNS.map(({ id, className, align }) => (
                  <span key={id} className={className}>
                    <SortButton {...by(id)} align={align} announce>
                      {t(`columns.${id}`)}
                    </SortButton>
                  </span>
                ))}
              </div>
              {visible.map((a) => (
                <ActRow
                  key={a.statementId}
                  view={a}
                  entry={entries[a.statementId]!}
                  client={clients[a.clientId] ?? ""}
                  address={a.address}
                  month={month}
                  open={open.has(a.statementId)}
                  selected={selected.has(a.statementId)}
                  checked={isChecked(a)}
                  onToggle={toggle}
                  onSelect={select}
                  onCheck={checkOne}
                  onChange={change}
                  onComment={setComment}
                  onPasteColumn={paste}
                  sending={sending?.has(a.statementId) ?? false}
                  onRecall={recallOne}
                  onAddElevator={setAdding}
                  onRemoveElevator={remove}
                  onDelete={askDelete}
                />
              ))}
            </div>
          </div>
        )}
      </Card>
      {bulk ? (
        <BulkDialog count={ticked.length} onClose={() => setBulk(false)} onApply={applyBulk} />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={t("deleteDialog.title", { count: deleting.length })}
          description={t(
            deleting.some((id) => byId.get(id)?.correction)
              ? "deleteDialog.correction"
              : "deleteDialog.description",
          )}
          confirmLabel={t("deleteDialog.confirm")}
          tone="danger"
          requireReason
          onConfirm={(reason) => {
            const kept = reason!.slice(0, REASON_LIMIT);
            for (const id of deleting) change(id, () => deleteAct(kept, newEditId));
            setSelected(new Set());
          }}
        />
      ) : null}
      {addingTo ? (
        <AddElevatorDialog
          client={clients[addingTo.clientId] ?? ""}
          clientId={addingTo.clientId}
          month={month}
          buildings={buildingsOf(acts, addingTo.clientId)}
          typed={entries[addingTo.statementId]!.edits.flatMap((e) =>
            e.kind === "unit_add" && e.newElevator?.newBuilding ? [e.newElevator.newBuilding] : [],
          )}
          find={actions.findElevators}
          findBuildings={actions.findBuildings}
          onClose={() => setAdding(null)}
          onAdd={(edit) => {
            change(addingTo.statementId, (edits) => [...edits, edit]);
            setAdding(null);
          }}
        />
      ) : null}
      {removing && removingFrom && removingUnit ? (
        <RemoveElevatorDialog
          code={removingUnit.code}
          month={month}
          onClose={() => setRemoving(null)}
          onRemove={(lastDay) => {
            change(removing.id, (edits) =>
              removeUnit(removingFrom, edits, removing.contractUnitId, lastDay, newEditId),
            );
            setRemoving(null);
          }}
        />
      ) : null}
    </div>
  );
}

const without = (set: ReadonlySet<string>, id: string) =>
  new Set([...set].filter((other) => other !== id));

/** The client's buildings, from all of its acts this month. */
function buildingsOf(acts: readonly ActView[], clientId: string) {
  const units = acts.filter((a) => a.clientId === clientId).flatMap((a) => a.act?.units ?? []);
  return [...new Map(units.map((u) => [u.buildingId, u.address]))].map(([id, address]) => ({
    id,
    address,
  }));
}
