"use client";

import { ArrowRight, Check, Undo2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatDate, formatMonth, type UiLocale } from "@/platform/dates";
import { formatMoney } from "@/platform/money";
import {
  Alert,
  Badge,
  Button,
  callAction,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Input,
  PageHeader,
  useActionRunner,
  useProblem,
  useToast,
} from "@/ui";

import type { ApproveActEditsResult, SentActEdits } from "../service/act-edits-decide";
import { useEditText } from "./edit-text";

/** The service decides at most this many acts in one call. */
const BATCH = 50;

export interface ActApprovalsScreenProps {
  items: readonly SentActEdits[];
  truncated: boolean;
  clients: Record<string, string>;
  contracts: Record<string, string>;
  /** Names of those who sent the edits, by user id. */
  people: Record<string, string>;
  actions: {
    preview: (values: unknown) => Promise<ActionResult<{ netBani: string; totalBani: string }>>;
    approve: (values: unknown) => Promise<ActionResult<ApproveActEditsResult>>;
    giveBack: (values: unknown) => Promise<ActionResult<void>>;
  };
}

/** What the approver changed on one card; nothing kept means "as sent". */
interface Choice {
  /** Edits left out of the approval. */
  left: ReadonlySet<string>;
  /** Today's total with the ticked edits, when it isn't the one sent. */
  totalBani: string | null;
  counting: boolean;
  /** Why the server refused this act, as a problem code. */
  refused: string | null;
}
const AS_SENT: Choice = { left: new Set(), totalBani: null, counting: false, refused: null };

/** Sent edits of acts, decided one by one or together (ADR-114). */
export function ActApprovalsScreen({
  items,
  truncated,
  clients,
  contracts,
  people,
  actions,
}: ActApprovalsScreenProps) {
  const t = useTranslations("billing.actApprovals");
  const locale = useLocale() as UiLocale;
  const router = useRouter();
  const run = useActionRunner();
  const report = useProblem();
  const toast = useToast();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<
    { kind: "all" } | { kind: "part" | "back"; item: SentActEdits } | null
  >(null);
  const counted = useRef(new Map<string, number>());

  // Edits taken back and sent again are looked at afresh.
  const keyOf = (item: SentActEdits) => `${item.set!.id}:${item.set!.version}`;
  const choiceOf = (item: SentActEdits) => choices[keyOf(item)] ?? AS_SENT;
  const patch = (item: SentActEdits, change: Partial<Choice>) =>
    setChoices((now) => {
      const key = keyOf(item);
      return { ...now, [key]: { ...(now[key] ?? AS_SENT), ...change } };
    });
  const totalOf = (item: SentActEdits) => choiceOf(item).totalBani ?? item.set!.totalBani;
  const kept = (item: SentActEdits, left = choiceOf(item).left) =>
    item.set!.edits.map((e) => e.edit.id).filter((id) => !left.has(id));

  const needle = query.trim().toLowerCase();
  const visible = items.filter(
    (i) =>
      needle === "" ||
      [
        clients[i.clientId] ?? "",
        contracts[i.contractId] ?? "",
        i.address ?? "",
        ...i.set!.edits.flatMap((e) => [e.label, e.address ?? ""]),
      ].some((text) => text.toLowerCase().includes(needle)),
  );
  // Acts decided in part need a reason, so they are approved on their own card.
  const whole = visible.filter((i) => choiceOf(i).left.size === 0);
  const ticked = whole.filter((i) => selected.has(i.set!.id));
  const deletions = ticked.filter((i) =>
    i.set!.edits.some((e) => e.edit.kind === "act_delete"),
  ).length;
  const months = [...new Set(visible.map((i) => i.month))];

  /** Asks what the act comes to with the ticked edits; the newest answer wins. */
  const recount = async (item: SentActEdits, left: ReadonlySet<string>, refused?: string) => {
    const setId = item.set!.id;
    const turn = (counted.current.get(setId) ?? 0) + 1;
    counted.current.set(setId, turn);
    const accept = kept(item, left);
    if (accept.length === 0) {
      return patch(item, { left, totalBani: null, counting: false, refused: null });
    }
    patch(item, { left, counting: true, refused: refused ?? null });
    const result = await callAction(() => actions.preview({ setId, accept }));
    if (counted.current.get(setId) !== turn) return;
    if (result.ok) return patch(item, { totalBani: result.data.totalBani, counting: false });
    patch(item, { counting: false, refused: result.problem.code });
  };

  const approve = async (chosen: readonly SentActEdits[], note?: string) => {
    setBusy(true);
    const refused: ApproveActEditsResult["refused"] = [];
    let approved = 0;
    try {
      for (let i = 0; i < chosen.length; i += BATCH) {
        const batch = chosen.slice(i, i + BATCH).map((item) => ({
          setId: item.set!.id,
          version: item.set!.version,
          expectedTotalBani: totalOf(item),
          ...(choiceOf(item).left.size > 0 ? { accept: kept(item), note } : {}),
        }));
        const result = await callAction(() => actions.approve({ items: batch }));
        if (!result.ok) {
          report(result.problem);
          break;
        }
        approved += result.data.approved.length;
        refused.push(...result.data.refused);
      }
    } finally {
      setBusy(false);
    }
    if (approved > 0) {
      toast.add({ tone: "success", title: t("approvedToast", { count: approved }) });
    }
    if (refused.length > 0) {
      toast.add({ tone: "warning", title: t("refusedToast", { count: refused.length }) });
    }
    for (const { setId, code } of refused) {
      const item = chosen.find((c) => c.set!.id === setId)!;
      if (code === "act_edit_total_changed") void recount(item, choiceOf(item).left, code);
      else patch(item, { refused: code });
    }
    setSelected(new Set());
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-section">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button
            iconLeft={<Check />}
            loading={busy}
            disabled={ticked.length === 0}
            onClick={() => setAsking({ kind: "all" })}
            data-guide="act-approvals.approve-ticked"
          >
            {t("approveTicked", { count: ticked.length })}
          </Button>
        }
      />
      {truncated ? <Alert tone="info">{t("truncated", { count: items.length })}</Alert> : null}
      {items.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} description={t("emptyHint")} icon={Check} />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4">
            <Checkbox
              label={t("tickAll")}
              checked={whole.length > 0 && ticked.length === whole.length}
              indeterminate={ticked.length > 0 && ticked.length < whole.length}
              onCheckedChange={(on) =>
                setSelected(on ? new Set(whole.map((i) => i.set!.id)) : new Set())
              }
            />
            <div className="w-full max-w-sm">
              <Input
                type="search"
                value={query}
                aria-label={t("search")}
                placeholder={t("search")}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          {visible.length === 0 ? <EmptyState title={t("nothingFound")} /> : null}
          {months.map((month) => (
            <section key={month} className="flex flex-col gap-3">
              <h2 className="text-section-title">
                {t("monthTitle", { month: formatMonth(month, locale) })}
              </h2>
              {visible
                .filter((i) => i.month === month)
                .map((item) => (
                  <ApprovalCard
                    key={item.set!.id}
                    item={item}
                    client={clients[item.clientId] ?? ""}
                    contract={[contracts[item.contractId] ?? item.act?.number, item.address]
                      .filter(Boolean)
                      .join(" · ")}
                    sender={people[item.sentBy] ?? null}
                    choice={choiceOf(item)}
                    selected={selected.has(item.set!.id)}
                    busy={busy}
                    onSelect={(on) =>
                      setSelected((now) => {
                        const next = new Set(now);
                        if (on) next.add(item.set!.id);
                        else next.delete(item.set!.id);
                        return next;
                      })
                    }
                    onKeep={(editId, keep) => {
                      const left = new Set(choiceOf(item).left);
                      if (keep) left.delete(editId);
                      else left.add(editId);
                      void recount(item, left);
                    }}
                    onApprove={() =>
                      choiceOf(item).left.size > 0
                        ? setAsking({ kind: "part", item })
                        : void approve([item])
                    }
                    onReturn={() => setAsking({ kind: "back", item })}
                  />
                ))}
            </section>
          ))}
        </>
      )}
      {asking?.kind === "all" ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setAsking(null)}
          title={t("approveTitle", { count: ticked.length })}
          description={
            <>
              {t("approveBody", {
                before: formatMoney(sum(ticked.map((i) => i.set!.beforeTotalBani))),
                after: formatMoney(sum(ticked.map(totalOf))),
              })}
              {deletions > 0 ? <b> {t("approveDeletes", { count: deletions })}</b> : null}
            </>
          }
          confirmLabel={t("approve")}
          onConfirm={async () => {
            await approve(ticked);
            setAsking(null);
          }}
        />
      ) : asking?.kind === "part" ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setAsking(null)}
          title={t("partTitle")}
          description={t("partBody", {
            kept: kept(asking.item).length,
            left: choiceOf(asking.item).left.size,
          })}
          confirmLabel={t("approvePart")}
          requireReason
          onConfirm={async (note) => {
            await approve([asking.item], note);
            setAsking(null);
          }}
        />
      ) : asking ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setAsking(null)}
          title={t("returnTitle")}
          description={t("returnBody")}
          confirmLabel={t("return")}
          tone="danger"
          requireReason
          onConfirm={async (note) => {
            const { id, version } = asking.item.set!;
            await run(() => actions.giveBack({ setId: id, version, note }), t("returnedToast"));
            setAsking(null);
          }}
        />
      ) : null}
    </div>
  );
}

const sum = (bani: readonly string[]) => bani.reduce((total, b) => total + BigInt(b), 0n);

function ApprovalCard({
  item,
  client,
  contract,
  sender,
  choice,
  selected,
  busy,
  onSelect,
  onKeep,
  onApprove,
  onReturn,
}: {
  item: SentActEdits;
  client: string;
  contract: string;
  sender: string | null;
  choice: Choice;
  selected: boolean;
  busy: boolean;
  onSelect: (on: boolean) => void;
  onKeep: (editId: string, keep: boolean) => void;
  onApprove: () => void;
  onReturn: () => void;
}) {
  const t = useTranslations("billing.actApprovals");
  const problems = useTranslations("problems");
  const textOf = useEditText(item.month);
  const set = item.set!;
  const partial = choice.left.size > 0;
  const none = choice.left.size === set.edits.length;
  const total = choice.totalBani ?? set.totalBani;
  return (
    <Card
      title={
        <span className="flex items-center gap-3">
          <Checkbox
            aria-label={t("tick", { number: contract })}
            checked={selected && !partial}
            disabled={partial}
            onCheckedChange={onSelect}
          />
          <span className="min-w-0">
            {client} <span className="font-normal text-text-muted">{contract}</span>
          </span>
        </span>
      }
      description={t(sender ? "sentBy" : "sent", {
        name: sender ?? "",
        date: formatDate(set.sentAt!),
      })}
      actions={
        <span className="flex flex-wrap items-center gap-2 text-body numeric" role="status">
          <span className="text-text-muted">{formatMoney(BigInt(set.beforeTotalBani))}</span>
          <ArrowRight aria-hidden="true" className="size-4 text-text-subtle" />
          <b>{choice.counting ? t("counting") : none ? "" : formatMoney(BigInt(total))}</b>
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        <ul className="flex flex-col divide-y divide-border">
          {set.edits.map((stored) => {
            const text = textOf(stored);
            const keep = !choice.left.has(stored.edit.id);
            return (
              <li key={stored.edit.id} className="flex items-start gap-3 py-2">
                <Checkbox
                  aria-label={t("keep", { what: text.what })}
                  checked={keep}
                  onCheckedChange={(on) => onKeep(stored.edit.id, on)}
                />
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="min-w-0 basis-72">{text.what}</span>
                  <span className="flex flex-wrap items-baseline gap-2 numeric">
                    {text.was ? <s className="text-text-subtle">{text.was}</s> : null}
                    <b>{text.now}</b>
                  </span>
                  {keep ? null : <Badge tone="neutral">{t("leftOut")}</Badge>}
                </span>
              </li>
            );
          })}
        </ul>
        {set.comment ? (
          <p className="text-text-muted">{t("comment", { text: set.comment })}</p>
        ) : null}
        {choice.refused ? (
          <Alert tone="warning">
            {problems.has(choice.refused) ? problems(choice.refused) : problems("internal")}
          </Alert>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" iconLeft={<Undo2 />} disabled={busy} onClick={onReturn}>
            {t("return")}
          </Button>
          <Button
            iconLeft={<Check />}
            disabled={busy || none || choice.counting}
            onClick={onApprove}
          >
            {t(partial ? "approvePart" : "approve")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
