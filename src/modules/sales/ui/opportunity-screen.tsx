"use client";

import { ChevronDown, Paperclip, RotateCcw, UserCheck, UserPlus } from "lucide-react";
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
  updateOpportunityFormSchema,
} from "../schemas";
import {
  ElevatorSpecCard,
  type ElevatorSpecView,
  type VendorRequestView,
} from "./elevator-spec-card";
import { leadFields } from "./lead-fields";
import type { OpportunityTab } from "./view";

/*
 * One opportunity (M6 phase 3; CRM revision 2): its details, the client's
 * elevator specification, files, and its history. Buttons follow the reader's permissions; every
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
  projectStage: string | null;
  buildingStage: string | null;
  ownerId: string;
  owner: string | null;
  estimatedBani: bigint | null;
  notes: string | null;
  lostReason: string | null;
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
  addSpec: Action;
  updateSpec: Action;
  removeSpec: Action;
  attach: Action;
}

type Dialog = null | "edit" | "qualify" | "newClient" | "lose" | "reopen" | "files";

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
  vendorRequests,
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
  specs: ElevatorSpecView[];
  /** Vendor requests made before CRM revision 2 (read only). */
  vendorRequests: VendorRequestView[];
  /** Files that answer no vendor request. */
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
  const pick = (list: string, value: string | null) =>
    value === null ? "—" : t(`${list}.${value}` as "projectStages.idea");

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
              {o.stage === "lead" || (o.stage === "offer" && o.site === null) ? (
                <Button
                  data-guide="sales.qualify"
                  iconLeft={<UserCheck />}
                  onClick={() => setDialog("qualify")}
                >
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
        guideId="sales.tab"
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
                      {
                        label: t("projectStage"),
                        value: pick("projectStages", o.projectStage),
                      },
                      {
                        label: t("buildingStage"),
                        value: pick("buildingStages", o.buildingStage),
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
                <ElevatorSpecCard
                  opportunityId={o.id}
                  specs={specs}
                  vendorRequests={vendorRequests}
                  writable={writable}
                  actions={{
                    add: actions.addSpec,
                    update: actions.updateSpec,
                    remove: actions.removeSpec,
                  }}
                />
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
            projectStage: o.projectStage ?? "",
            buildingStage: o.buildingStage ?? "",
            ownerId: o.ownerId,
            estimatedBani: o.estimatedBani,
            notes: o.notes ?? "",
          }}
          fields={leadFields(t, {
            sites,
            owners,
            siteRequired: o.stage !== "lead" && o.site !== null,
            ownerRequired: true,
          })}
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
