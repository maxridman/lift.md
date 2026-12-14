"use client";

import {
  ChevronDown,
  FileCheck,
  Paperclip,
  Plus,
  RotateCcw,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FileList,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  type StoredFileItem,
  Tabs,
  Timeline,
  useActionRunner,
} from "@/ui";

import { isOpen, OPPORTUNITY_SOURCES, type OpportunityStage } from "../engine/pipeline";
import {
  attachSalesFilesSchema,
  qualifyOpportunityFormSchema,
  receiveSpecSchema,
  requestSpecSchema,
  updateOpportunityFormSchema,
} from "../schemas";
import type { OpportunityTab } from "./view";

/*
 * One opportunity (M6 phase 3): its details, vendor specification requests
 * and files, and its history. Buttons follow the reader's permissions; every
 * action checks again on the server.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface OpportunityView {
  id: string;
  number: string;
  title: string;
  stage: OpportunityStage;
  version: number;
  /** "clientId:buildingId" for the edit form, or null for a prospect only. */
  site: string | null;
  siteLabel: string | null;
  prospectName: string | null;
  prospectPhone: string | null;
  prospectEmail: string | null;
  source: string;
  ownerId: string;
  owner: string | null;
  estimatedBani: bigint | null;
  notes: string | null;
  lostReason: string | null;
}

export interface SpecView {
  id: string;
  vendorName: string;
  requirements: string;
  neededBy: string | null;
  status: "requested" | "received" | "cancelled";
  requestedAt: string;
  requestedBy: string | null;
  cancelReason: string | null;
  files: StoredFileItem[];
}

export interface HistoryView {
  id: number;
  at: string;
  actor: string;
  /** Already translated. */
  summary: string;
}

export interface OpportunityActions {
  update: Action;
  qualify: Action;
  markLost: Action;
  reopen: Action;
  requestSpec: Action;
  receiveSpec: Action;
  cancelSpec: Action;
  attach: Action;
}

type Dialog =
  | null
  | "edit"
  | "qualify"
  | "newClient"
  | "lose"
  | "reopen"
  | "spec"
  | "files"
  | { receive: string }
  | { cancel: string };

const FILE_ACCEPT = "image/*,application/pdf";

/** What the page's "new client" form gets from the lead it qualifies. */
export interface NewClientSlot {
  opportunityId: string;
  version: number;
  prospect: { name: string | null; phone: string | null; email: string | null };
  onClose: () => void;
}

export function OpportunityScreen({
  opportunity: o,
  tab,
  specs,
  files,
  history,
  sites,
  owners,
  canWrite,
  actions,
  offers,
  newClient,
}: {
  opportunity: OpportunityView;
  tab: OpportunityTab;
  specs: SpecView[];
  /** Files that answer no specification request. */
  files: StoredFileItem[];
  history: HistoryView[];
  sites: { value: string; label: string; hint?: string }[];
  owners: { value: string; label: string }[];
  canWrite: boolean;
  actions: OpportunityActions;
  /** The offers tab (rendered by the page with its own data and actions). */
  offers?: ReactNode;
  /**
   * "Add new client" in Qualify (Max 2026-12-14): the page's form that adds the
   * client (found in the state register) and its building, then qualifies the
   * lead. Absent for users who may not add clients.
   */
  newClient?: (slot: NewClientSlot) => ReactNode;
}) {
  const t = useTranslations("sales");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const run = useActionRunner();
  const [dialog, setDialog] = useState<Dialog>(null);
  const open = isOpen(o.stage);
  const writable = canWrite && open;
  const close = () => setDialog(null);

  const go = (next: OpportunityTab) =>
    router.replace(next === "overview" ? pathname : `${pathname}?tab=${next}`, { scroll: false });

  const receiving =
    dialog && typeof dialog === "object" && "receive" in dialog ? dialog.receive : null;
  const cancelling =
    dialog && typeof dialog === "object" && "cancel" in dialog ? dialog.cancel : null;

  return (
    <>
      <PageHeader
        title={`${o.number} · ${o.title}`}
        status={<StatusBadge domain="opportunity" status={o.stage} />}
        meta={
          <span>
            {o.siteLabel ?? o.prospectName ?? "—"}
            {o.owner ? ` · ${t("ownedBy", { owner: o.owner })}` : ""}
          </span>
        }
        breadcrumbs={[
          { label: tn("groupSales") },
          { label: t("title"), href: "/sales" },
          { label: o.number },
        ]}
        actions={
          writable ? (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="secondary" iconRight={<ChevronDown />}>
                      {t("more")}
                    </Button>
                  }
                />
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => setDialog("edit")}>{t("edit")}</DropdownMenuItem>
                  <DropdownMenuItem tone="danger" onClick={() => setDialog("lose")}>
                    {t("markLost")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {o.stage === "lead" ? (
                <Button iconLeft={<UserCheck />} onClick={() => setDialog("qualify")}>
                  {t("qualify")}
                </Button>
              ) : null}
            </>
          ) : canWrite && o.stage === "lost" ? (
            <Button
              variant="secondary"
              iconLeft={<RotateCcw />}
              onClick={() => setDialog("reopen")}
            >
              {t("reopen")}
            </Button>
          ) : null
        }
      />
      {o.stage === "lost" && o.lostReason ? (
        <p className="mb-4 text-secondary text-text-muted">
          {t("lostBecause", { reason: o.lostReason })}
        </p>
      ) : null}
      <Tabs<OpportunityTab>
        value={tab}
        onValueChange={go}
        items={[
          {
            value: "overview",
            label: t("tabOverview"),
            content: (
              <div className="flex flex-col gap-6">
                <Card title={t("details")}>
                  <DescriptionList
                    items={[
                      { label: t("site"), value: o.siteLabel ?? "—" },
                      { label: t("prospectName"), value: o.prospectName ?? "—" },
                      { label: t("prospectPhone"), value: o.prospectPhone ?? "—" },
                      { label: t("prospectEmail"), value: o.prospectEmail ?? "—" },
                      {
                        label: t("source"),
                        value: (OPPORTUNITY_SOURCES as readonly string[]).includes(o.source)
                          ? t(`sources.${o.source as "other"}`)
                          : o.source,
                      },
                      { label: t("owner"), value: o.owner ?? "—" },
                      {
                        label: t("estimated"),
                        value:
                          o.estimatedBani === null ? "—" : <MoneyText bani={o.estimatedBani} />,
                      },
                      ...(o.notes ? [{ label: t("notes"), value: o.notes, wide: true }] : []),
                    ]}
                  />
                </Card>
                <Card
                  title={t("specs.title")}
                  actions={
                    writable ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<Plus />}
                        onClick={() => setDialog("spec")}
                      >
                        {t("specs.request")}
                      </Button>
                    ) : null
                  }
                >
                  {specs.length === 0 ? (
                    <p className="text-secondary text-text-muted">{t("specs.none")}</p>
                  ) : (
                    <ul
                      className="flex flex-col divide-y divide-border"
                      aria-label={t("specs.title")}
                    >
                      {specs.map((s) => (
                        <li key={s.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-body font-medium">{s.vendorName}</span>
                            <StatusBadge domain="specRequest" status={s.status} />
                          </div>
                          <p className="text-secondary whitespace-pre-line">{s.requirements}</p>
                          <p className="text-secondary text-text-muted">
                            {t("specs.requested")} <DateText value={s.requestedAt} />
                            {s.requestedBy ? ` · ${s.requestedBy}` : ""}
                            {s.neededBy ? (
                              <>
                                {" · "}
                                {t("specs.neededBy")} <DateText value={s.neededBy} />
                              </>
                            ) : null}
                          </p>
                          {s.cancelReason ? (
                            <p className="text-secondary text-text-muted">
                              {t("specs.cancelledBecause", { reason: s.cancelReason })}
                            </p>
                          ) : null}
                          {s.files.length ? <FileList files={s.files} /> : null}
                          {writable && s.status === "requested" ? (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                iconLeft={<FileCheck />}
                                onClick={() => setDialog({ receive: s.id })}
                              >
                                {t("specs.receive")}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setDialog({ cancel: s.id })}
                              >
                                {t("specs.cancel")}
                              </Button>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                <Card
                  title={t("files")}
                  actions={
                    writable ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<Paperclip />}
                        onClick={() => setDialog("files")}
                      >
                        {t("addFiles")}
                      </Button>
                    ) : null
                  }
                >
                  <FileList files={files} />
                </Card>
              </div>
            ),
          },
          {
            value: "offers",
            label: t("tabOffers"),
            content: offers ?? null,
          },
          {
            value: "history",
            label: t("tabHistory"),
            content: (
              <Card>
                {history.length === 0 ? (
                  <p className="text-secondary text-text-muted">{t("noHistory")}</p>
                ) : (
                  <Timeline
                    items={history.map((h) => ({
                      id: String(h.id),
                      at: <DateText value={h.at} format="datetime" />,
                      actor: h.actor,
                      summary: h.summary,
                    }))}
                  />
                )}
              </Card>
            ),
          },
        ]}
      />

      {dialog === "edit" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="opportunity-edit"
          title={t("edit")}
          schema={updateOpportunityFormSchema}
          defaults={{
            id: o.id,
            version: o.version,
            title: o.title,
            site: o.site,
            prospectName: o.prospectName ?? "",
            prospectPhone: o.prospectPhone ?? "",
            prospectEmail: o.prospectEmail ?? "",
            source: o.source,
            ownerId: o.ownerId,
            estimatedBani: o.estimatedBani,
            notes: o.notes ?? "",
          }}
          fields={[
            { name: "title", label: t("opportunityTitle"), required: true },
            {
              name: "prospectName",
              label: t("prospectName"),
              hint: t("prospectHint"),
              conditional: true,
            },
            { name: "prospectPhone", label: t("prospectPhone"), kind: "tel" },
            { name: "prospectEmail", label: t("prospectEmail"), kind: "email" },
            {
              name: "site",
              label: t("site"),
              kind: "search",
              options: sites,
              required: o.stage !== "lead",
              hint: t("siteHint"),
            },
            {
              name: "source",
              label: t("source"),
              kind: "select",
              required: true,
              options: OPPORTUNITY_SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) })),
            },
            { name: "ownerId", label: t("owner"), kind: "select", required: true, options: owners },
            { name: "estimatedBani", label: t("estimated"), kind: "money" },
            { name: "notes", label: t("notes"), kind: "textarea" },
          ]}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
      {dialog === "qualify" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="opportunity-qualify"
          title={t("qualify")}
          intro={newClient ? t("qualifyIntroNew") : t("qualifyIntro")}
          schema={qualifyOpportunityFormSchema}
          defaults={{ id: o.id, version: o.version, site: o.site ?? "" }}
          lead={
            newClient
              ? () => (
                  <div className="flex flex-col gap-2 border-b border-border pb-4">
                    <p className="text-body text-text-muted">{t("qualifyNotClient")}</p>
                    <Button
                      variant="secondary"
                      iconLeft={<UserPlus />}
                      onClick={() => setDialog("newClient")}
                    >
                      {t("qualifyNewClient")}
                    </Button>
                  </div>
                )
              : undefined
          }
          fields={[
            {
              name: "site",
              label: t("site"),
              kind: "search",
              required: true,
              options: sites,
              hint: t("qualifySiteHint"),
            },
          ]}
          action={actions.qualify}
          success={t("qualified")}
        />
      ) : null}
      {dialog === "newClient" && newClient
        ? newClient({
            opportunityId: o.id,
            version: o.version,
            prospect: { name: o.prospectName, phone: o.prospectPhone, email: o.prospectEmail },
            onClose: close,
          })
        : null}
      {dialog === "spec" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="spec-request"
          title={t("specs.request")}
          intro={t("specs.requestIntro")}
          schema={requestSpecSchema}
          defaults={{ opportunityId: o.id, vendorName: "", requirements: "", neededBy: null }}
          fields={[
            { name: "vendorName", label: t("specs.vendor"), required: true },
            {
              name: "requirements",
              label: t("specs.requirements"),
              kind: "textarea",
              required: true,
              hint: t("specs.requirementsHint"),
            },
            { name: "neededBy", label: t("specs.neededBy"), kind: "date" },
          ]}
          action={actions.requestSpec}
          success={t("specs.requestedDone")}
        />
      ) : null}
      {receiving ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="spec-receive"
          title={t("specs.receive")}
          intro={t("specs.receiveIntro")}
          schema={receiveSpecSchema}
          defaults={{ id: receiving, fileIds: [] }}
          fields={[
            {
              name: "fileIds",
              label: t("specs.files"),
              kind: "files",
              required: true,
              upload: { purpose: "sales.files", accept: FILE_ACCEPT, maxFiles: 20 },
            },
          ]}
          action={actions.receiveSpec}
          success={t("specs.received")}
        />
      ) : null}
      {dialog === "files" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="opportunity-files"
          title={t("addFiles")}
          schema={attachSalesFilesSchema}
          defaults={{ opportunityId: o.id, fileIds: [] }}
          fields={[
            {
              name: "fileIds",
              label: t("files"),
              kind: "files",
              required: true,
              upload: { purpose: "sales.files", accept: FILE_ACCEPT, maxFiles: 20 },
            },
          ]}
          action={actions.attach}
          success={t("filesAdded")}
        />
      ) : null}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(v) => !v && close()}
        title={t("specs.cancel")}
        description={t("specs.cancelDescription")}
        confirmLabel={t("specs.cancel")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          if (!cancelling) return;
          await run(
            () => actions.cancelSpec({ id: cancelling, reason: reason ?? "" }),
            t("specs.cancelled"),
          );
          close();
        }}
      />
      <ConfirmDialog
        open={dialog === "lose"}
        onOpenChange={(v) => !v && close()}
        title={t("markLost")}
        description={t("markLostDescription", { number: o.number })}
        confirmLabel={t("markLost")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          await run(() => actions.markLost({ id: o.id, reason: reason ?? "" }), t("lost"));
          close();
        }}
      />
      <ConfirmDialog
        open={dialog === "reopen"}
        onOpenChange={(v) => !v && close()}
        title={t("reopen")}
        description={t("reopenDescription")}
        confirmLabel={t("reopen")}
        requireReason
        onConfirm={async (reason) => {
          await run(() => actions.reopen({ id: o.id, reason: reason ?? "" }), t("reopened"));
          close();
        }}
      />
    </>
  );
}
