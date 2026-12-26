import { notFound } from "next/navigation";

import { currentRates } from "@/modules/currency";
import {
  getQuotes,
  getRequest,
  listBuyers,
  listImportRates,
  listPartSearches,
  listSuppliers,
  type RequestStatus,
  type SafetyKind,
} from "@/modules/procurement";
import { getElevator } from "@/modules/register";
import { QuotesCard } from "@/modules/procurement/ui/quotes-card";
import { SafetyCard } from "@/modules/procurement/ui/safety-card";
import { RequestScreen } from "@/modules/procurement/ui/request-screen";
import { MailOrigin } from "@/modules/mail/ui/mail-origin";
import { can, type ActorContext } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { orNotFound } from "../../../register/_lib";
import { mailOrigins } from "../../../mail/_lib";
import { originLabels, procurementReader, procurementStaffNames } from "../../_lib";
import {
  addCertificatesAction,
  cancelRequestAction,
  chooseQuoteAction,
  createQuoteAction,
  markOrderedAction,
  readSupplierAnswerAction,
  receiveLinesAction,
  removeCertificateAction,
  setImportRateAction,
  setPaidAmountAction,
  setRequestBuyerAction,
  setSafetyKindAction,
  startPartSearchAction,
  updateQuoteAction,
  withdrawQuoteAction,
} from "../../actions";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed-in user, or the user a job acts for. */
const userOf = (actor: ActorContext) =>
  actor.kind === "user" ? actor.userId : (actor.onBehalfOf ?? null);

/** Procurement: one purchase request (procurement.read). */
export default async function RequestPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await procurementReader(locale);
  if (!UUID.test(id)) notFound();
  const db = getDb();
  const detail = await orNotFound(getRequest(db, actor, { id }));
  const r = detail.request;
  const manage = can(actor, "procurement.manage");
  const open = r.status !== "received" && r.status !== "cancelled";
  const seesPrices = can(actor, "procurement.quote.read");
  const searches = manage && seesPrices && can(actor, "procurement.sourcing.use");
  const [origins, names, suppliers, buyers, mail, comparison, rates, exchange, found, elevator] =
    await Promise.all([
      originLabels(actor, locale, [r]),
      procurementStaffNames(actor),
      manage && r.status === "new" ? listSuppliers(db, actor, { limit: 500 }) : [],
      manage && open ? listBuyers(db, actor) : [],
      mailOrigins(db, actor, "purchase_request", [r.id]),
      seesPrices ? getQuotes(db, actor, { id: r.id }) : null,
      seesPrices ? listImportRates(db, actor) : [],
      seesPrices && can(actor, "currency.read") ? currentRates(db, actor) : null,
      searches ? listPartSearches(db, actor, { id: r.id }) : [],
      // Its make and model go into the search and the message to suppliers; nothing else of it.
      manage && seesPrices && r.elevatorId && can(actor, "register.read")
        ? getElevator(db, actor, r.elevatorId)
        : null,
    ]);
  const own = r.requestedBy === userOf(actor);
  const thread = mail.get(r.id);
  const supplierOptions = suppliers.map((s) => ({ value: s.id, label: s.name }));
  const quotes = comparison ? (
    <QuotesCard
      requestId={r.id}
      today={todayInChisinau(new Date())}
      items={detail.lines.map((l) => ({
        id: l.id,
        name: l.name,
        code: l.code,
        quantity: l.quantity,
        unit: l.unit,
      }))}
      quotes={comparison.quotes}
      previous={comparison.previous}
      paidBani={comparison.paidBani}
      rates={rates}
      exchangeRates={exchange?.official}
      suppliers={supplierOptions}
      search={searches ? { latest: found, start: startPartSearchAction } : null}
      readAnswer={searches ? readSupplierAnswerAction : null}
      lift={{ make: elevator?.manufacturer ?? null, model: elevator?.model ?? null }}
      safety={detail.lines.some((l) => l.safetyKind !== null && l.safetyKind !== "none")}
      can={{
        edit: manage && r.status === "new",
        recordPaid: manage && r.status !== "new" && r.status !== "cancelled",
        settings: can(actor, "procurement.sourcing.settings"),
      }}
      actions={{
        create: createQuoteAction,
        update: updateQuoteAction,
        withdraw: withdrawQuoteAction,
        choose: chooseQuoteAction,
        paid: setPaidAmountAction,
        rate: setImportRateAction,
      }}
    />
  ) : null;
  return (
    <RequestScreen
      mailOrigin={thread ? <MailOrigin thread={thread} /> : null}
      safety={
        <SafetyCard
          request={{ id: r.id, version: r.version }}
          lines={detail.lines.map((l) => ({
            id: l.id,
            name: l.name,
            safetyKind: l.safetyKind as SafetyKind | null,
            certificates: detail.certificates
              .filter((c) => c.lineId === l.id)
              .map((c) => ({
                id: c.id,
                name: c.name,
                mimeType: c.mimeType,
                sizeBytes: c.sizeBytes,
              })),
          }))}
          can={{ answer: manage && r.status === "new", attach: manage && r.status !== "cancelled" }}
          actions={{
            kind: setSafetyKindAction,
            attach: addCertificatesAction,
            remove: removeCertificateAction,
          }}
        />
      }
      quotes={quotes}
      orderSupplierId={comparison?.quotes.find((q) => q.chosen)?.supplierId ?? null}
      request={{
        id: r.id,
        number: r.number,
        status: r.status as RequestStatus,
        version: r.version,
        origin: origins.get(r.id) ?? "",
        requester: names.get(r.requestedBy) ?? "",
        assignee: r.assigneeId ? (names.get(r.assigneeId) ?? "") : null,
        assigneeId: r.assigneeId,
        referenceUrl: r.referenceUrl,
        files: detail.files,
        createdAt: r.createdAt.toISOString(),
        neededBy: r.neededBy,
        note: r.note,
        supplier: detail.supplierName,
        orderReference: r.orderReference,
        orderedAt: r.orderedAt?.toISOString() ?? null,
        expectedOn: r.expectedOn,
        receivedAt: r.receivedAt?.toISOString() ?? null,
        cancelReason: r.cancelReason,
        lines: detail.lines.map((l) => ({
          id: l.id,
          name: l.name,
          code: l.code,
          quantity: l.quantity,
          ordered: l.quantityOrdered,
          unit: l.unit,
          received: l.quantityReceived,
        })),
      }}
      suppliers={supplierOptions}
      buyers={buyers.map((b) => ({ value: b.id, label: b.name }))}
      can={{
        manage,
        cancel: manage || (own && r.status === "new" && can(actor, "procurement.request.create")),
      }}
      actions={{
        order: markOrderedAction,
        receive: receiveLinesAction,
        cancel: cancelRequestAction,
        buyer: setRequestBuyerAction,
      }}
    />
  );
}
