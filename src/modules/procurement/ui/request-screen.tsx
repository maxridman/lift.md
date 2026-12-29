"use client";

import { Ban, PackageCheck, Send, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  DescriptionList,
  FileList,
  defineTableState,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  type StatusOf,
  useTableUrlState,
} from "@/ui";

import {
  cancelRequestSchema,
  markOrderedSchema,
  receiveLinesSchema,
  setRequestBuyerSchema,
} from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** One purchase request with its lines (serializable, names already resolved). */
export interface RequestDetailView {
  id: string;
  number: string;
  status: StatusOf<"purchaseRequest">;
  version: number;
  origin: string;
  requester: string;
  /** Who buys it, null when nobody was named (CRM revision 1, remark 2). */
  assignee: string | null;
  assigneeId: string | null;
  /** A link to the item, such as a shop page. */
  referenceUrl: string | null;
  /** Photos and files that show what to buy. */
  files: { id: string; name: string; mimeType: string; sizeBytes: number }[];
  createdAt: string;
  neededBy: string | null;
  note: string | null;
  supplier: string | null;
  orderReference: string | null;
  orderedAt: string | null;
  expectedOn: string | null;
  receivedAt: string | null;
  cancelReason: string | null;
  lines: {
    id: string;
    name: string;
    code: string | null;
    quantity: string;
    /** How much was ordered, when it isn't the quantity asked for (ADR-106). */
    ordered?: string | null;
    unit: string;
    received: string;
  }[];
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

/** Quantities in whole thousandths, as the engine counts them. */
const milli = (q: string) => Math.round(Number(q) * 1000);
const fromMilli = (n: number) => String(n / 1000);
const remaining = (l: RequestDetailView["lines"][number]) =>
  fromMilli(Math.max(milli(l.ordered ?? l.quantity) - milli(l.received), 0));

/**
 * One purchase request (M4 phase 7, ADR-058): ordering, receiving and
 * cancelling show only to who may do them; the services check again.
 */
export function RequestScreen({
  request,
  suppliers,
  buyers = [],
  mailOrigin = null,
  safety = null,
  quotes = null,
  orderSupplierId = null,
  can,
  actions,
}: {
  request: RequestDetailView;
  suppliers: { value: string; label: string }[];
  /** Who may buy, for "Change Buyer" (PR G). */
  buyers?: { value: string; label: string }[];
  /** The email it was made from, for its readers (M9 phase 5). */
  mailOrigin?: ReactNode;
  /** Safety parts and their certificates (ADR-106). */
  safety?: ReactNode;
  /** Quotes and prices, for whoever may see them (ADR-106). */
  quotes?: ReactNode;
  /** The chosen quote's supplier, filled in when ordering. */
  orderSupplierId?: string | null;
  can: { manage: boolean; cancel: boolean };
  actions: { order: Action; receive: Action; cancel: Action; buyer?: Action };
}) {
  const t = useTranslations("procurement.request");
  const tr = useTranslations("procurement.requests");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(tableDef, "l");
  const [dialog, setDialog] = useState<null | "order" | "receive" | "cancel" | "buyer">(null);
  const close = (o: boolean) => !o && setDialog(null);
  const s = request.status;
  const receivable = s === "ordered" || s === "partially_received";
  const open = request.lines.filter((l) => milli(remaining(l)) > 0);

  const columns: SortableColumn<RequestDetailView["lines"][number]>[] = [
    {
      id: "name",
      header: t("name"),
      card: "title",
      hideable: false,
      sortValue: (l) => l.name,
      cell: (l) => <span className="font-medium">{l.name}</span>,
    },
    {
      id: "code",
      header: t("code"),
      card: "subtitle",
      sortValue: (l) => l.code,
      cell: (l) => l.code ?? "—",
    },
    {
      id: "quantity",
      header: t("quantity"),
      align: "end",
      nowrap: true,
      sortValue: (l) => milli(l.quantity),
      cell: (l) => (
        <span className="numeric">
          {l.quantity} {l.unit}
        </span>
      ),
    },
    ...(request.lines.some((l) => l.ordered && milli(l.ordered) !== milli(l.quantity))
      ? [
          {
            id: "ordered",
            header: t("quantityOrdered"),
            align: "end" as const,
            sortValue: (l: RequestDetailView["lines"][number]) => milli(l.ordered ?? l.quantity),
            cell: (l: RequestDetailView["lines"][number]) => (
              <span className="numeric">
                {l.ordered ?? l.quantity} {l.unit}
              </span>
            ),
          },
        ]
      : []),
    {
      id: "received",
      header: t("received"),
      align: "end",
      nowrap: true,
      sortValue: (l) => milli(l.received),
      cell: (l) => (
        <span className="numeric">
          {l.received} {l.unit}
        </span>
      ),
    },
  ];

  const at = (v: string | null) => (v ? <DateText value={v} /> : "—");
  return (
    <>
      <PageHeader
        title={request.number}
        status={<StatusBadge domain="purchaseRequest" status={s} />}
        meta={<span>{request.origin}</span>}
        breadcrumbs={[
          { label: tn("groupProcurement") },
          { label: tr("title"), href: "/procurement/requests" },
          { label: request.number },
        ]}
        actions={
          <>
            {can.manage && actions.buyer && s !== "received" && s !== "cancelled" ? (
              <Button
                variant="secondary"
                iconLeft={<UserRound />}
                onClick={() => setDialog("buyer")}
              >
                {t("changeBuyer")}
              </Button>
            ) : null}
            {can.cancel && (s === "new" || s === "ordered") ? (
              <Button variant="secondary" iconLeft={<Ban />} onClick={() => setDialog("cancel")}>
                {t("cancel")}
              </Button>
            ) : null}
            {can.manage && s === "new" ? (
              <Button
                data-guide="requests.order"
                iconLeft={<Send />}
                onClick={() => setDialog("order")}
              >
                {t("markOrdered")}
              </Button>
            ) : null}
            {can.manage && receivable ? (
              <Button
                data-guide="requests.receive"
                iconLeft={<PackageCheck />}
                onClick={() => setDialog("receive")}
              >
                {t("receive")}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex flex-col gap-6">
        <Card title={t("details")}>
          <DescriptionList
            items={[
              { label: t("origin"), value: request.origin },
              ...(mailOrigin ? [{ label: t("email"), value: mailOrigin }] : []),
              { label: t("requester"), value: request.requester || "—" },
              { label: t("assignee"), value: request.assignee || "—" },
              { label: t("requestedAt"), value: at(request.createdAt) },
              { label: t("neededBy"), value: at(request.neededBy) },
              { label: t("supplier"), value: request.supplier ?? "—" },
              { label: t("orderReference"), value: request.orderReference ?? "—" },
              { label: t("orderedAt"), value: at(request.orderedAt) },
              { label: t("expectedOn"), value: at(request.expectedOn) },
              ...(request.receivedAt
                ? [{ label: t("receivedAt"), value: at(request.receivedAt) }]
                : []),
              ...(request.cancelReason
                ? [{ label: t("cancelReason"), value: request.cancelReason, wide: true }]
                : []),
              ...(request.note ? [{ label: t("note"), value: request.note, wide: true }] : []),
              ...(request.referenceUrl
                ? [
                    {
                      label: t("referenceUrl"),
                      value: (
                        <a
                          href={request.referenceUrl}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="break-all text-primary hover:underline"
                        >
                          {request.referenceUrl}
                        </a>
                      ),
                      wide: true,
                    },
                  ]
                : []),
            ]}
          />
        </Card>
        {request.files.length > 0 ? (
          <Card title={t("files")}>
            <FileList files={request.files} />
          </Card>
        ) : null}
        <DataTable
          tableId="procurement-request-lines"
          label={t("lines")}
          columns={columns}
          rows={request.lines}
          getRowId={(l) => l.id}
          state={state}
          onStateChange={setState}
          status="ready"
          empty={{ title: t("lines") }}
        />
        {safety}
        {quotes}
      </div>
      {dialog === "order" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="request-order"
          title={t("orderTitle", { number: request.number })}
          intro={t("orderIntro")}
          submitLabel={t("markOrdered")}
          schema={markOrderedSchema}
          defaults={{ id: request.id, version: request.version, supplierId: orderSupplierId }}
          fields={[
            { name: "supplierId", label: t("supplier"), kind: "search", options: suppliers },
            { name: "orderReference", label: t("orderReference") },
            { name: "expectedOn", label: t("expectedOn"), kind: "date" },
          ]}
          action={actions.order}
          success={t("ordered")}
        />
      ) : null}
      {dialog === "receive" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="request-receive"
          title={t("receiveTitle", { number: request.number })}
          intro={t("receiveIntro")}
          submitLabel={t("receive")}
          schema={receiveLinesSchema}
          defaults={{
            id: request.id,
            version: request.version,
            lines: open.map((l) => ({ lineId: l.id, quantity: remaining(l) })),
          }}
          fields={[
            {
              name: "lines",
              label: t("lines"),
              kind: "rows",
              rows: {
                legend: (i) => {
                  const l = open[i];
                  return l
                    ? `${l.name} · ${t("remaining", { quantity: remaining(l), unit: l.unit })}`
                    : "";
                },
                fields: [{ name: "quantity", label: t("quantity"), required: true }],
              },
            },
          ]}
          action={actions.receive}
          success={t("receivedDone")}
        />
      ) : null}
      {dialog === "buyer" && actions.buyer ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="request-buyer"
          title={t("changeBuyer")}
          intro={t("buyerHint")}
          schema={setRequestBuyerSchema}
          defaults={{ id: request.id, version: request.version, assigneeId: request.assigneeId }}
          fields={[{ name: "assigneeId", label: t("assignee"), kind: "select", options: buyers }]}
          action={actions.buyer}
          success={t("buyerSaved")}
        />
      ) : null}
      {dialog === "cancel" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="request-cancel"
          title={t("cancelTitle", { number: request.number })}
          intro={t("cancelIntro")}
          submitLabel={t("cancel")}
          schema={cancelRequestSchema}
          defaults={{ id: request.id, version: request.version }}
          fields={[{ name: "reason", label: t("reason"), kind: "textarea", required: true }]}
          action={actions.cancel}
          success={t("cancelledDone")}
        />
      ) : null}
    </>
  );
}
