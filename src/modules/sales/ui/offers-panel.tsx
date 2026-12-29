"use client";

import { CircleCheck, FilePlus2, Pencil, Send, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Link } from "@/i18n/navigation";
import { formatDate } from "@/platform/dates";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  FileList,
  MoneyText,
  SchemaFormDrawer,
  StatusBadge,
  type StoredFileItem,
  useActionRunner,
  SortTh,
  useRowSort,
} from "@/ui";

import { type OfferVat, priceOffer } from "../engine/offer";
import {
  approveOfferSchema,
  draftOfferSchema,
  OFFER_BUILDING_TYPES,
  MAX_OFFER_LINES,
  updateOfferDraftSchema,
} from "../schemas";
import { milestoneRowsField, plannedBani } from "./milestone-fields";

/*
 * The offers of one opportunity (M6 phase 5): every version, newest first,
 * with its lines, totals, PDF and decision. Sales drafts, edits and submits;
 * the approver approves with payment milestones or returns with a note.
 * Every action checks again on the server.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface OfferLineView {
  description: string;
  quantity: string;
  unit: string;
  unitPriceBani: bigint;
  netBani: bigint;
  vatBani: bigint;
}

export interface MilestoneView {
  label: string;
  amountBani: bigint;
  dueKind: string;
  dueStage: string | null;
  dueOn: string | null;
}

export interface OfferView {
  id: string;
  number: string;
  version: number;
  status: "draft" | "submitted" | "approved" | "returned" | "superseded";
  revision: number;
  validUntil: string | null;
  notes: string | null;
  /** Draft lines, or the frozen lines of a submitted version. */
  lines: OfferLineView[];
  netBani: bigint | null;
  vatBani: bigint | null;
  grossBani: bigint | null;
  submittedAt: string | null;
  submittedBy: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  pdf: StoredFileItem | null;
  contract: {
    status: "awaiting_registration" | "registered" | "cancelled";
    milestones: MilestoneView[];
    /** The project carrying out the contract, when the reader may open projects. */
    projectId: string | null;
  } | null;
}

/** "on signing", "after Installation", "on 1 March 2027": when a milestone is due. */
export function useDueLabel() {
  const t = useTranslations("sales.offers");
  const tp = useTranslations("projects");
  return (m: Pick<MilestoneView, "dueKind" | "dueStage" | "dueOn">) =>
    m.dueKind === "stage" && m.dueStage
      ? t("dueAtStage", { stage: tp(`stages.${m.dueStage as "installation"}`) })
      : m.dueKind === "date" && m.dueOn
        ? t("dueOn", { date: formatDate(m.dueOn) })
        : t("dueOnSigning");
}

export interface OfferActions {
  draft: Action;
  update: Action;
  submit: Action;
  approve: Action;
  return: Action;
}

const NEW_LINE = { description: "", quantity: "1", unit: "buc", unitPriceBani: null };

type Dialog = null | "edit" | "submit" | "approve" | "return" | "prospect";

/** "2.500" -> "2.5", "10" stays "10" (only decimals lose trailing zeros). */
export function trimQuantity(q: string): string {
  return q.includes(".") ? q.replace(/0+$/, "").replace(/\.$/, "") : q;
}

/** Live totals of draft rows; null while a row is still incomplete or no VAT rule is set. */
function liveTotals(rows: unknown, vat: OfferVat | null) {
  if (!Array.isArray(rows)) return null;
  try {
    const lines = rows.map((r: Record<string, unknown>) => {
      if (typeof r.unitPriceBani !== "bigint") throw new RangeError("incomplete");
      return {
        description: String(r.description ?? ""),
        quantity: String(r.quantity ?? ""),
        unit: String(r.unit ?? ""),
        unitPriceBani: r.unitPriceBani,
      };
    });
    const net = priceOffer(lines, { ruleId: "", treatment: "exempt", rateBp: 0 });
    // Without a VAT rule the net is known, VAT and the total are not.
    return vat ? { ...priceOffer(lines, vat), known: true } : { ...net, known: false };
  } catch {
    return null;
  }
}

export function OffersPanel({
  opportunityId,
  offers,
  vat,
  canDraft,
  canWrite,
  canApprove,
  prospect = false,
  actions,
}: {
  opportunityId: string;
  offers: OfferView[];
  /** Today's installation-work VAT for this building, for the live totals (null: none set). */
  vat: OfferVat | null;
  /** A new offer (or the next version) may be started. */
  canDraft: boolean;
  /** Drafts may be edited and submitted. */
  canWrite: boolean;
  canApprove: boolean;
  /**
   * No client yet (ADR-082): the first draft asks for the building type and
   * document language, and approval waits until sales adds the client.
   */
  prospect?: boolean;
  actions: OfferActions;
}) {
  const t = useTranslations("sales.offers");
  const tp = useTranslations("projects");
  const run = useActionRunner();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const live = offers.find((o) => o.status === "draft" || o.status === "submitted") ?? null;
  const returned = offers[0]?.status === "returned";
  const approved = offers.some((o) => o.status === "approved");
  const [drafting, setDrafting] = useState(false);
  const approveTotal = live?.grossBani ?? null;

  const dueLabel = useDueLabel();

  return (
    <div className="flex flex-col gap-6">
      {canDraft && !live && !approved ? (
        <div>
          <Button
            data-guide="offers.new"
            iconLeft={<FilePlus2 />}
            loading={drafting}
            disabled={drafting}
            onClick={() => {
              if (prospect && !returned) {
                setDialog("prospect");
                return;
              }
              setDrafting(true);
              // A refusal is already shown by the runner.
              run(
                () => actions.draft({ opportunityId }),
                returned ? t("nextDrafted") : t("drafted"),
              )
                .catch(() => undefined)
                .finally(() => setDrafting(false));
            }}
          >
            {returned ? t("nextVersion") : t("new")}
          </Button>
        </div>
      ) : null}
      {offers.length === 0 ? (
        <Card>
          <p className="text-secondary text-text-muted">{t("none")}</p>
        </Card>
      ) : null}
      {offers.map((o) => {
        const draft = o.status === "draft";
        const totals = draft ? liveTotals(o.lines, vat) : null;
        const net = draft ? (totals?.netBani ?? null) : o.netBani;
        const vatBani = draft ? (totals?.known ? totals.vatBani : null) : o.vatBani;
        const gross = draft ? (totals?.known ? totals.grossBani : null) : o.grossBani;
        return (
          <Card
            key={o.id}
            title={t("versionTitle", { number: o.number, version: o.version })}
            description={
              o.validUntil ? t("validUntil", { date: formatDate(o.validUntil) }) : undefined
            }
            actions={<StatusBadge domain="offer" status={o.status} />}
            padding="none"
          >
            <OfferLines
              lines={
                draft
                  ? o.lines.map((l, i) => ({ ...l, netBani: totals?.lines[i]?.netBani ?? 0n }))
                  : o.lines
              }
            >
              <tr>
                <td colSpan={3} className="px-4 py-2 text-right text-text-muted">
                  {t("totalNet")}
                </td>
                <td className="px-4 py-2 text-right">
                  {net === null ? "—" : <MoneyText bani={net} />}
                </td>
              </tr>
              <tr>
                <td colSpan={3} className="px-4 py-2 text-right text-text-muted">
                  {draft && !vat ? t("vatUnknown") : t("totalVat")}
                </td>
                <td className="px-4 py-2 text-right">
                  {vatBani === null ? "—" : <MoneyText bani={vatBani} />}
                </td>
              </tr>
              <tr className="font-medium">
                <td colSpan={3} className="px-4 py-2 text-right">
                  {t("totalGross")}
                </td>
                <td className="px-4 py-2 text-right">
                  {gross === null ? "—" : <MoneyText bani={gross} />}
                </td>
              </tr>
            </OfferLines>
            <div className="flex flex-col gap-3 p-4">
              {draft ? <p className="text-secondary text-text-muted">{t("draftHint")}</p> : null}
              {o.notes ? <p className="text-secondary whitespace-pre-line">{o.notes}</p> : null}
              {o.submittedAt ? (
                <p className="text-secondary text-text-muted">
                  {t("submitted")} <DateText value={o.submittedAt} format="datetime" />
                  {o.submittedBy ? ` · ${o.submittedBy}` : ""}
                </p>
              ) : null}
              {o.decidedAt ? (
                <p className="text-secondary text-text-muted">
                  {o.status === "approved" ? t("approvedAt") : t("returnedAt")}{" "}
                  <DateText value={o.decidedAt} format="datetime" />
                  {o.decidedBy ? ` · ${o.decidedBy}` : ""}
                  {o.decisionNote ? ` · ${o.decisionNote}` : ""}
                </p>
              ) : null}
              {o.pdf ? (
                <FileList files={[o.pdf]} />
              ) : o.submittedAt ? (
                <p className="text-secondary text-text-muted">{t("pdfPending")}</p>
              ) : null}
              {o.contract ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-label font-medium">{t("contract")}</span>
                    <StatusBadge domain="salesContract" status={o.contract.status} />
                    {o.contract.projectId ? (
                      <Link
                        href={`/projects/${o.contract.projectId}`}
                        className="text-secondary font-medium text-primary hover:underline"
                      >
                        {t("openProject")}
                      </Link>
                    ) : null}
                  </div>
                  <ul className="flex flex-col gap-1" aria-label={t("milestones")}>
                    {o.contract.milestones.map((m, i) => (
                      <li key={i} className="flex justify-between gap-4 text-secondary">
                        <span>
                          {m.label} · {dueLabel(m)}
                        </span>
                        <MoneyText bani={m.amountBani} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {draft && canWrite ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    data-guide="offers.edit"
                    variant="secondary"
                    iconLeft={<Pencil />}
                    onClick={() => setDialog("edit")}
                  >
                    {t("edit")}
                  </Button>
                  <Button
                    data-guide="offers.send"
                    iconLeft={<Send />}
                    disabled={o.lines.length === 0}
                    onClick={() => setDialog("submit")}
                  >
                    {t("submit")}
                  </Button>
                </div>
              ) : null}
              {o.status === "submitted" && canApprove && prospect ? (
                <Alert tone="info">{t("clientBeforeApproval")}</Alert>
              ) : null}
              {o.status === "submitted" && canApprove ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    data-guide="offers.approve"
                    iconLeft={<CircleCheck />}
                    disabled={prospect}
                    onClick={() => setDialog("approve")}
                  >
                    {t("approve")}
                  </Button>
                  <Button
                    data-guide="offers.return"
                    variant="secondary"
                    iconLeft={<Undo2 />}
                    onClick={() => setDialog("return")}
                  >
                    {t("return")}
                  </Button>
                </div>
              ) : null}
            </div>
          </Card>
        );
      })}

      {dialog === "edit" && live ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="offer-edit"
          title={t("editTitle", { number: live.number, version: live.version })}
          intro={t("editIntro")}
          schema={updateOfferDraftSchema}
          defaults={{
            id: live.id,
            revision: live.revision,
            validUntil: live.validUntil,
            notes: live.notes ?? "",
            lines: live.lines.length
              ? live.lines.map((l) => ({
                  description: l.description,
                  quantity: trimQuantity(l.quantity),
                  unit: l.unit,
                  unitPriceBani: l.unitPriceBani,
                }))
              : [NEW_LINE],
          }}
          fields={[
            {
              name: "lines",
              label: t("lines"),
              kind: "rows",
              rows: {
                legend: (i) => t("line", { index: i + 1 }),
                add: {
                  label: t("addLine"),
                  removeLabel: t("removeLine"),
                  row: NEW_LINE,
                  max: MAX_OFFER_LINES,
                },
                fields: [
                  { name: "description", label: t("description"), required: true },
                  { name: "quantity", label: t("quantity"), required: true },
                  { name: "unit", label: t("unit"), required: true },
                  { name: "unitPriceBani", label: t("unitPrice"), kind: "money", required: true },
                ],
              },
            },
            { name: "validUntil", label: t("validUntilLabel"), kind: "date" },
            { name: "notes", label: t("notes"), kind: "textarea", hint: t("notesHint") },
          ]}
          summary={(values) => {
            const totals = liveTotals(values.lines, vat);
            return (
              <dl className="flex flex-col gap-1 text-secondary">
                <div className="flex justify-between gap-4">
                  <dt className="text-text-muted">{t("totalNet")}</dt>
                  <dd className="text-right">
                    {totals ? <MoneyText bani={totals.netBani} /> : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-text-muted">{vat ? t("totalVat") : t("vatUnknown")}</dt>
                  <dd className="text-right">
                    {totals?.known ? <MoneyText bani={totals.vatBani} /> : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="font-medium">{t("totalGross")}</dt>
                  <dd className="text-right font-medium">
                    {totals?.known ? <MoneyText bani={totals.grossBani} /> : "—"}
                  </dd>
                </div>
              </dl>
            );
          }}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
      {dialog === "prospect" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="offer-prospect"
          title={t("new")}
          intro={t("prospectIntro")}
          schema={draftOfferSchema}
          defaults={{ opportunityId, buildingType: "residential", documentLocale: "ro" }}
          fields={[
            {
              name: "buildingType",
              kind: "select",
              label: t("buildingType"),
              hint: t("buildingTypeHint"),
              required: true,
              options: OFFER_BUILDING_TYPES.map((b) => ({
                value: b,
                label: t(`buildingTypes.${b}`),
              })),
            },
            {
              name: "documentLocale",
              kind: "select",
              label: t("documentLocale"),
              required: true,
              options: [
                { value: "ro", label: "Română" },
                { value: "ru", label: "Русский" },
              ],
            },
          ]}
          action={actions.draft}
          success={t("drafted")}
        />
      ) : null}
      {dialog === "approve" && live && approveTotal !== null ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="offer-approve"
          title={t("approveTitle", { number: live.number, version: live.version })}
          intro={t("approveIntro")}
          schema={approveOfferSchema}
          defaults={{
            id: live.id,
            note: "",
            milestones: [
              {
                label: t("advance"),
                amountBani: approveTotal,
                dueKind: "signing",
                dueStage: "",
                dueOn: null,
              },
            ],
          }}
          fields={[
            milestoneRowsField(t, tp),
            { name: "note", label: t("approveNote"), kind: "textarea" },
          ]}
          summary={(values) => {
            const left = approveTotal - plannedBani(values);
            return (
              <dl className="flex flex-col gap-1 text-secondary">
                <div className="flex justify-between gap-4">
                  <dt className="text-text-muted">{t("totalGross")}</dt>
                  <dd className="text-right">
                    <MoneyText bani={approveTotal} />
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="font-medium">{t("leftToPlan")}</dt>
                  <dd className="text-right font-medium">
                    <MoneyText bani={left} />
                  </dd>
                </div>
              </dl>
            );
          }}
          action={actions.approve}
          success={t("approved")}
          idempotent
        />
      ) : null}
      <ConfirmDialog
        guideId="offers.submit-yes"
        open={dialog === "submit" && live !== null}
        onOpenChange={(v) => !v && close()}
        title={t("submit")}
        description={t("submitDescription")}
        confirmLabel={t("submit")}
        onConfirm={async () => {
          if (!live) return;
          await run(
            () => actions.submit({ id: live.id, revision: live.revision }),
            t("submittedDone"),
          );
          close();
        }}
      />
      <ConfirmDialog
        guideId="offers.return-yes"
        open={dialog === "return" && live !== null}
        onOpenChange={(v) => !v && close()}
        title={t("return")}
        description={t("returnDescription")}
        confirmLabel={t("return")}
        requireReason
        onConfirm={async (note) => {
          if (!live) return;
          await run(() => actions.return({ id: live.id, note: note ?? "" }), t("returned"));
          close();
        }}
      />
    </div>
  );
}

/** An offer's lines; the totals (`children`) stay last however they are sorted. */
function OfferLines({ lines, children }: { lines: readonly OfferLineView[]; children: ReactNode }) {
  const t = useTranslations("sales.offers");
  const { rows, by } = useRowSort(lines, {
    description: (l) => l.description,
    quantity: (l) => Number(l.quantity),
    unitPrice: (l) => l.unitPriceBani,
    net: (l) => l.netBani,
  });
  return (
    <table className="w-full text-left text-body" aria-label={t("lines")}>
      <thead>
        <tr className="border-b border-border text-label text-text-muted">
          <SortTh {...by("description")} className="px-4 py-2 font-medium">
            {t("description")}
          </SortTh>
          <SortTh {...by("quantity")} align="end" className="px-4 py-2 font-medium">
            {t("quantity")}
          </SortTh>
          <SortTh {...by("unitPrice")} align="end" className="px-4 py-2 font-medium">
            {t("unitPrice")}
          </SortTh>
          <SortTh {...by("net")} align="end" className="px-4 py-2 font-medium">
            {t("net")}
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={4} className="px-4 py-3 text-secondary text-text-muted">
              {t("noLines")}
            </td>
          </tr>
        ) : (
          rows.map((l, i) => (
            <tr key={i} className="border-b border-border">
              <td className="px-4 py-2">{l.description}</td>
              <td className="px-4 py-2 text-right numeric">
                {`${trimQuantity(l.quantity)} ${l.unit}`}
              </td>
              <td className="px-4 py-2 text-right">
                <MoneyText bani={l.unitPriceBani} />
              </td>
              <td className="px-4 py-2 text-right">
                <MoneyText bani={l.netBani} />
              </td>
            </tr>
          ))
        )}
        {children}
      </tbody>
    </table>
  );
}
