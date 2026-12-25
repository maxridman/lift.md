"use client";

import { Ban, ClipboardPen, ExternalLink, Handshake, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  useActionRunner,
} from "@/ui";

import { DECLINE_REASONS, PARTICIPATION_STATUSES } from "../engine/tenders";
import { decideTenderSchema, saveParticipationSchema } from "../schemas";
import { TenderValue } from "./tender-value";
import { mtenderUrl, type TenderDetailView } from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const WHOLE_TENDER = "-";

/** The money field works on bigint bani; the page hands amounts over as text. */
const toBani = (v: string | null): bigint | null => (v === null ? null : BigInt(v));

/**
 * One public tender (ADR-095): what MTender publishes, why the CRM
 * suggested it, the decision (tenders.decide) and our participation
 * (tenders.bid). Buttons show only to who may use them; the services check again.
 */
export function TenderScreen({
  tender,
  leads,
  can,
  actions,
}: {
  tender: TenderDetailView;
  leads: { value: string; label: string }[];
  can: { decide: boolean; bid: boolean };
  actions: { decide: Action; participation: Action };
}) {
  const t = useTranslations("tenders");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [dialog, setDialog] = useState<null | "participate" | "decline" | "undo" | "bid">(null);
  const close = (o: boolean) => !o && setDialog(null);
  const p = tender.participation;
  const undoable = tender.decision === "declined" || (p !== null && p.status === "preparing");
  const lotRows = tender.lots.length > 0 ? tender.lots : null;
  const lotTitle = (id: string) =>
    id === WHOLE_TENDER ? t("wholeTender") : (tender.lots.find((l) => l.id === id)?.title ?? id);
  const at = (v: string | null, format: "date" | "datetime" = "date") =>
    v ? <DateText value={v} format={format} /> : "—";

  return (
    <>
      <PageHeader
        title={tender.title}
        status={
          p ? (
            <StatusBadge domain="tenderBid" status={p.status} />
          ) : (
            <StatusBadge domain="tender" status={tender.decision} />
          )
        }
        meta={<span>{tender.buyer ?? "—"}</span>}
        breadcrumbs={[
          { label: tn("groupProcurement") },
          { label: t("title"), href: "/procurement/tenders" },
          { label: tender.ocid },
        ]}
        actions={
          <>
            <a
              href={mtenderUrl(tender.ocid)}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className={buttonVariants({ variant: "secondary" })}
            >
              <ExternalLink aria-hidden />
              {t("openOnMtender")}
            </a>
            {can.decide && undoable ? (
              <Button
                data-guide="tenders.undo"
                variant="secondary"
                iconLeft={<Undo2 />}
                onClick={() => setDialog("undo")}
              >
                {t("undo")}
              </Button>
            ) : null}
            {can.decide && tender.decision === "suggested" ? (
              <>
                <Button variant="secondary" iconLeft={<Ban />} onClick={() => setDialog("decline")}>
                  {t("decline")}
                </Button>
                <Button
                  data-guide="tenders.participate"
                  iconLeft={<Handshake />}
                  onClick={() => setDialog("participate")}
                >
                  {t("participate")}
                </Button>
              </>
            ) : null}
            {can.bid && p ? (
              <Button
                data-guide="tenders.fill-in"
                iconLeft={<ClipboardPen />}
                onClick={() => setDialog("bid")}
              >
                {t("fillIn")}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex flex-col gap-6">
        {!tender.open && tender.decision === "suggested" ? (
          <Alert tone="info" title={t("closedHint")} />
        ) : null}
        {p?.suggestedOutcome && p.status === "submitted" ? (
          <Alert tone="info" title={t(`outcomeHint.${p.suggestedOutcome}`)} />
        ) : null}
        <Card title={t("details")}>
          <DescriptionList
            items={[
              { label: t("buyer"), value: tender.buyer ?? "—" },
              { label: t("buyerIdno"), value: tender.buyerIdno ?? "—" },
              { label: t("region"), value: tender.region ?? "—" },
              {
                label: t("value"),
                value: <TenderValue bani={tender.valueBani} currency={tender.currency} />,
              },
              { label: t("bidDeadline"), value: at(tender.bidDeadline, "datetime") },
              { label: t("enquiryDeadline"), value: at(tender.enquiryDeadline, "datetime") },
              { label: t("published"), value: at(tender.publishedAt) },
              { label: t("method"), value: tender.procurementMethod ?? "—" },
              { label: t("sourceStatus"), value: tender.sourceStatus ?? "—" },
              { label: t("ocid"), value: <span className="numeric">{tender.ocid}</span> },
              {
                label: t("why"),
                value: [...tender.matchedCpv, ...tender.matchedKeywords].join(", ") || "—",
                wide: true,
              },
              ...(tender.description
                ? [{ label: t("tenderDescription"), value: tender.description, wide: true }]
                : []),
              ...(tender.decision !== "suggested"
                ? [
                    {
                      label: t("decision"),
                      value: (
                        <span>
                          {t(`decisions.${tender.decision}`)}
                          {tender.declineReason ? ` · ${t(`reasons.${tender.declineReason}`)}` : ""}
                          {tender.decidedBy ? ` · ${tender.decidedBy}` : ""}
                        </span>
                      ),
                    },
                    { label: t("decidedAt"), value: at(tender.decidedAt, "datetime") },
                    ...(tender.decisionNote
                      ? [{ label: t("note"), value: tender.decisionNote, wide: true }]
                      : []),
                  ]
                : []),
            ]}
          />
        </Card>
        {p ? (
          <Card title={t("participation")}>
            <DescriptionList
              items={[
                {
                  label: t("bidStatus"),
                  value: <StatusBadge domain="tenderBid" status={p.status} />,
                },
                { label: t("lead"), value: p.lead ?? "—" },
                { label: t("platform"), value: p.platform ?? "—" },
                { label: t("submittedOn"), value: at(p.submittedOn) },
                {
                  label: t("guarantee"),
                  value: p.guaranteeBani ? (
                    <TenderValue bani={p.guaranteeBani} currency="MDL" />
                  ) : (
                    "—"
                  ),
                },
                { label: t("guaranteeBank"), value: p.guaranteeBank ?? "—" },
                { label: t("guaranteeDueOn"), value: at(p.guaranteeDueOn) },
                ...p.lots.map((l) => ({
                  label: lotTitle(l.lotId),
                  value: l.priceBani ? (
                    <span>
                      <TenderValue bani={l.priceBani} currency="MDL" />{" "}
                      {l.vatIncluded ? t("vatIncluded") : t("vatExcluded")}
                    </span>
                  ) : (
                    "—"
                  ),
                })),
                ...(p.questions ? [{ label: t("questions"), value: p.questions, wide: true }] : []),
                ...(p.notes ? [{ label: t("notes"), value: p.notes, wide: true }] : []),
              ]}
            />
          </Card>
        ) : null}
        {lotRows ? (
          <Card title={t("lots")}>
            <ul className="flex flex-col divide-y divide-border">
              {lotRows.map((l) => (
                <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{l.title}</span>
                  <TenderValue bani={l.valueBani} currency={l.currency} />
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        {tender.items.length > 0 ? (
          <Card title={t("items")}>
            <ul className="flex flex-col divide-y divide-border">
              {tender.items.map((i, n) => (
                <li key={n} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{i.description}</span>
                  <span className="text-text-muted numeric">{i.cpv ?? ""}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        <Card title={t("documents")}>
          {tender.documents.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {tender.documents.map((d) => (
                <li key={d.url}>
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="break-all text-primary hover:underline"
                  >
                    {d.title}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">{t("noDocuments")}</p>
          )}
        </Card>
        {tender.awards.length > 0 ? (
          <Card title={t("awards")}>
            <ul className="flex flex-col divide-y divide-border">
              {tender.awards.map((a, n) => (
                <li key={n} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>
                    {a.supplier}
                    {a.won ? ` · ${t("awardWon")}` : ""}
                  </span>
                  <TenderValue bani={a.valueBani} currency={tender.currency} />
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>

      {dialog === "participate" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="tender-participate"
          title={t("participateTitle")}
          intro={t("participateIntro")}
          submitLabel={t("participate")}
          schema={decideTenderSchema}
          defaults={{ id: tender.id, version: tender.version, decision: "participate" }}
          fields={[{ name: "note", label: t("note"), kind: "textarea" }]}
          action={actions.decide}
          success={t("participating")}
        />
      ) : null}
      {dialog === "decline" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="tender-decline"
          title={t("declineTitle")}
          submitLabel={t("decline")}
          schema={decideTenderSchema}
          defaults={{ id: tender.id, version: tender.version, decision: "declined" }}
          fields={[
            {
              name: "reason",
              label: t("declineReason"),
              kind: "select",
              required: true,
              options: DECLINE_REASONS.map((r) => ({ value: r, label: t(`reasons.${r}`) })),
            },
            { name: "note", label: t("note"), kind: "textarea" },
          ]}
          action={actions.decide}
          success={t("declined")}
        />
      ) : null}
      <ConfirmDialog
        guideId="tenders.undo-yes"
        open={dialog === "undo"}
        onOpenChange={close}
        title={t("undoTitle")}
        description={t("undoDescription")}
        confirmLabel={t("undo")}
        onConfirm={async () => {
          await run(
            () => actions.decide({ id: tender.id, version: tender.version, decision: "suggested" }),
            t("undone"),
          );
          setDialog(null);
        }}
      />
      {dialog === "bid" && p ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="tender-participation"
          title={t("fillIn")}
          intro={t("fillInIntro")}
          schema={saveParticipationSchema}
          defaults={{
            id: tender.id,
            version: p.version,
            status: p.status,
            leadUserId: p.leadUserId,
            platform: p.platform,
            guaranteeBani: toBani(p.guaranteeBani),
            guaranteeBank: p.guaranteeBank,
            guaranteeDueOn: p.guaranteeDueOn,
            submittedAt: p.submittedOn,
            notes: p.notes,
            questions: p.questions,
            lots: (lotRows ?? [{ id: WHOLE_TENDER }]).map((l) => {
              const saved = p.lots.find((x) => x.lotId === l.id);
              return {
                lotId: l.id,
                priceBani: toBani(saved?.priceBani ?? null),
                vatIncluded: saved?.vatIncluded ?? false,
              };
            }),
          }}
          fields={[
            {
              name: "status",
              label: t("bidStatus"),
              kind: "select",
              required: true,
              options: PARTICIPATION_STATUSES.map((s) => ({
                value: s,
                label: t(`bidStatuses.${s}`),
              })),
            },
            {
              name: "submittedAt",
              label: t("submittedOn"),
              kind: "date",
              hint: t("submittedOnHint"),
            },
            {
              name: "leadUserId",
              label: t("lead"),
              kind: "select",
              // A lead who no longer works with tenders stays selectable until changed.
              options:
                p.leadUserId && !leads.some((l) => l.value === p.leadUserId)
                  ? [
                      ...leads,
                      { value: p.leadUserId, label: t("leadLeft", { name: p.lead ?? "—" }) },
                    ]
                  : leads,
            },
            {
              name: "platform",
              label: t("platform"),
              kind: "select",
              hint: t("platformHint"),
              options: [...new Set([...tender.platforms, ...(p.platform ? [p.platform] : [])])].map(
                (v) => ({ value: v, label: v }),
              ),
            },
            {
              name: "lots",
              label: t("prices"),
              kind: "rows",
              rows: {
                legend: (_i, row) => lotTitle(String(row.lotId)),
                fields: [
                  { name: "priceBani", label: t("price"), kind: "money" },
                  { name: "vatIncluded", label: t("vatIncluded"), kind: "checkbox" },
                ],
              },
            },
            { name: "guaranteeBani", label: t("guarantee"), kind: "money" },
            { name: "guaranteeBank", label: t("guaranteeBank") },
            { name: "guaranteeDueOn", label: t("guaranteeDueOn"), kind: "date" },
            {
              name: "questions",
              label: t("questions"),
              kind: "textarea",
              hint: t("questionsHint"),
            },
            { name: "notes", label: t("notes"), kind: "textarea" },
          ]}
          action={actions.participation}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
