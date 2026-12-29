"use client";

import { Archive, Building2, FileText, Pencil, Plus, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  EmptyState,
  PageHeader,
  PermissionGate,
  StatusBadge,
  Tabs,
  usePermissions,
  useToast,
  SchemaFormDrawer,
  useActionRunner,
} from "@/ui";

import {
  addBankAccountAction,
  addContactAction,
  archiveBankAccountAction,
  archiveClientAction,
  archiveContactAction,
  createBuildingAction,
  createContractAction,
  createElevatorAction,
  setPrimaryBankAccountAction,
  updateBuildingAction,
  updateClientAction,
  updateContactAction,
} from "../actions";
import {
  addBankAccountSchema,
  addContactSchema,
  createBuildingSchema,
  createContractSchema,
  createElevatorSchema,
  setBuildingTypeSchema,
  updateBuildingSchema,
  updateClientSchema,
  updateContactSchema,
} from "../schemas";
import type { ClientDetail } from "../service/queries";
import {
  bankAccountFields,
  buildingFields,
  clientDefaults,
  clientFields,
  contactFields,
  contractFields,
  elevatorDefaults,
  elevatorFields,
} from "./client-fields";
import type { ElevatorRowView } from "./elevators-screen";

type Building = ClientDetail["buildings"][number];
type Contact = ClientDetail["contacts"][number];
type BankAccount = ClientDetail["bankAccounts"][number];

type Open =
  | { kind: "editClient" }
  | { kind: "archiveClient" }
  | { kind: "addBuilding" }
  | { kind: "editBuilding"; building: Building }
  | { kind: "setType"; building: Building }
  | { kind: "addElevator"; building: Building }
  | { kind: "addContract" }
  | { kind: "addBank" }
  | { kind: "archiveBank"; account: BankAccount }
  | { kind: "addContact" }
  | { kind: "editContact"; contact: Contact }
  | { kind: "archiveContact"; contact: Contact }
  | null;

/** A client with its buildings, elevators, contracts, bank accounts and contacts. */
export function ClientDetailScreen({
  client,
  elevators,
  registerPanel,
  setBuildingType,
  typeOnActs = [],
}: {
  client: ClientDetail;
  elevators: ElevatorRowView[];
  /** The areas a building's elevator codes can start with (ADR-094). */
  /** The "State register" panel (ADR-062), under the details; absent without companydir.read. */
  registerPanel?: ReactNode;
  /** App-level action: a billed building's type changes on its act (ADR-114). */
  setBuildingType: (values: unknown) => Promise<ActionResult<void>>;
  /** Buildings an act already bills, for people whose changes need approval. */
  typeOnActs?: readonly string[];
}) {
  const t = useTranslations("register");
  const tn = useTranslations("nav");
  const permissions = usePermissions();
  const toast = useToast();
  const router = useRouter();
  const run = useActionRunner();
  const [open, setOpen] = useState<Open>(null);
  const close = (next: boolean) => (next ? undefined : setOpen(null));
  const canWrite = permissions.has("register.client.write") && !client.archived;
  const canBuild = permissions.has("register.building.write") && !client.archived;
  const canElevator = permissions.has("register.elevator.write") && !client.archived;
  const canContract = permissions.has("register.contract.write") && !client.archived;
  const idnoWarning = (v: { warnings?: string[] }) => {
    if (v.warnings?.includes("idno_check_digit")) {
      toast.add({ tone: "warning", title: t("client.idnoWarning") });
    }
  };

  const rowClass = "flex flex-wrap items-center justify-between gap-3 px-card py-3";
  const muted = "text-secondary text-text-muted";

  return (
    <>
      <PageHeader
        title={client.legalName}
        status={client.archived ? <Badge>{t("client.archived")}</Badge> : undefined}
        breadcrumbs={[
          { label: tn("groupRegister") },
          { label: t("clients.title"), href: "/register/clients" },
          { label: client.shortName ?? client.legalName },
        ]}
        meta={
          <>
            {client.idno ? <span className="numeric">IDNO {client.idno}</span> : null}
            <span>{client.legalAddress}</span>
          </>
        }
        actions={
          canWrite ? (
            <>
              <Button
                data-guide="clients.archive"
                variant="secondary"
                iconLeft={<Archive />}
                onClick={() => setOpen({ kind: "archiveClient" })}
              >
                {t("client.archive")}
              </Button>
              <Button
                variant="secondary"
                iconLeft={<Pencil />}
                onClick={() => setOpen({ kind: "editClient" })}
              >
                {t("form.edit")}
              </Button>
            </>
          ) : undefined
        }
      />

      {/* The lists come first (Max, 2026-12-14); details and the State Register below. */}
      <Tabs
        guideId="clients.tab"
        items={[
          {
            value: "buildings",
            label: t("client.buildings"),
            count: client.buildings.length,
            content: (
              <Card
                padding="none"
                title={t("client.buildings")}
                actions={
                  canBuild ? (
                    <Button
                      size="sm"
                      iconLeft={<Plus />}
                      onClick={() => setOpen({ kind: "addBuilding" })}
                      data-guide="buildings.new"
                    >
                      {t("building.new")}
                    </Button>
                  ) : undefined
                }
              >
                {client.buildings.length === 0 ? (
                  <EmptyState icon={Building2} title={t("building.empty")} />
                ) : (
                  <ul className="mt-3 divide-y divide-border border-t border-border">
                    {client.buildings.map((b) => (
                      <li key={b.id} className={rowClass}>
                        <div className="flex min-w-0 flex-col">
                          <span className="font-medium text-text">
                            {b.addressLine}
                            {b.name ? ` · ${b.name}` : ""}
                          </span>
                          <span className={muted}>
                            {b.locality} · {t("building.elevatorCount", { count: b.elevatorCount })}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={b.type === "commercial" ? "warning" : "neutral"}>
                            {t(`building.types.${b.type}`)}
                          </Badge>
                          {canElevator ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              iconLeft={<Plus />}
                              onClick={() => setOpen({ kind: "addElevator", building: b })}
                              data-guide="elevators.new"
                            >
                              {t("elevator.new")}
                            </Button>
                          ) : null}
                          {canBuild ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setOpen({ kind: "editBuilding", building: b })}
                            >
                              {t("form.edit")}
                            </Button>
                          ) : null}
                          <PermissionGate
                            permissions={permissions}
                            permission="register.building.set_type"
                          >
                            {!client.archived && !typeOnActs.includes(b.id) ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setOpen({ kind: "setType", building: b })}
                              >
                                {t("building.setType")}
                              </Button>
                            ) : null}
                          </PermissionGate>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ),
          },
          {
            value: "elevators",
            label: t("client.elevators"),
            count: elevators.length,
            content: (
              <Card padding="none">
                {elevators.length === 0 ? (
                  <EmptyState title={t("elevators.empty")} />
                ) : (
                  <ul className="divide-y divide-border">
                    {elevators.map((e) => (
                      <li key={e.id} className={rowClass}>
                        <div className="flex min-w-0 flex-col">
                          <Link
                            href={`/register/elevators/${e.id}`}
                            className="font-medium text-text numeric underline underline-offset-4 hover:text-primary"
                          >
                            {e.internalCode}
                          </Link>
                          <span className={muted}>
                            {e.addressLine}
                            {e.entrance ? `, ${e.entrance}` : ""} · {t(`elevator.kinds.${e.kind}`)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className={muted}>
                            {e.contractNumber ?? t("elevator.noContract")}
                          </span>
                          <StatusBadge domain="elevator" status={e.status} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ),
          },
          {
            value: "contracts",
            label: t("client.contracts"),
            count: client.contracts.length,
            content: (
              <Card
                padding="none"
                title={t("client.contracts")}
                actions={
                  canContract ? (
                    <Button
                      size="sm"
                      iconLeft={<Plus />}
                      onClick={() => setOpen({ kind: "addContract" })}
                    >
                      {t("contract.new")}
                    </Button>
                  ) : undefined
                }
              >
                {client.contracts.length === 0 ? (
                  <EmptyState icon={FileText} title={t("contract.empty")} />
                ) : (
                  <ul className="mt-3 divide-y divide-border border-t border-border">
                    {client.contracts.map((k) => (
                      <li key={k.id} className={rowClass}>
                        <div className="flex min-w-0 flex-col">
                          <Link
                            data-guide="clients.contract"
                            href={`/register/contracts/${k.id}`}
                            className="font-medium text-text underline underline-offset-4 hover:text-primary"
                          >
                            {t("contract.titleNumber", { number: k.number })}
                          </Link>
                          <span className={muted}>
                            {t(`contract.kinds.${k.kind}`)} · <DateText value={k.validFrom} />
                            {" – "}
                            {k.validUntil ? (
                              <DateText value={k.validUntil} />
                            ) : (
                              t("contract.openEnded")
                            )}
                          </span>
                        </div>
                        <StatusBadge
                          domain="contract"
                          status={k.status as "draft" | "active" | "terminated"}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ),
          },
          {
            value: "bank",
            label: t("client.bankAccounts"),
            count: client.bankAccounts.length,
            content: (
              <Card
                padding="none"
                title={t("client.bankAccounts")}
                actions={
                  canWrite ? (
                    <Button
                      data-guide="clients.bank-new"
                      size="sm"
                      iconLeft={<Plus />}
                      onClick={() => setOpen({ kind: "addBank" })}
                    >
                      {t("bank.new")}
                    </Button>
                  ) : undefined
                }
              >
                {client.bankAccounts.length === 0 ? (
                  <EmptyState title={t("bank.empty")} />
                ) : (
                  <ul className="mt-3 divide-y divide-border border-t border-border">
                    {client.bankAccounts.map((a) => (
                      <li key={a.id} className={rowClass}>
                        <div className="flex min-w-0 flex-col">
                          <span className="font-medium break-all text-text numeric">{a.iban}</span>
                          <span className={muted}>{a.bankBic ?? "—"}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {a.isPrimary ? <Badge tone="primary">{t("bank.primary")}</Badge> : null}
                          {canWrite && !a.isPrimary ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              iconLeft={<Star />}
                              onClick={() =>
                                run(
                                  () => setPrimaryBankAccountAction({ bankAccountId: a.id }),
                                  t("bank.primarySet"),
                                ).catch(() => undefined)
                              }
                            >
                              {t("bank.makePrimary")}
                            </Button>
                          ) : null}
                          {canWrite ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setOpen({ kind: "archiveBank", account: a })}
                            >
                              {t("form.remove")}
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ),
          },
          {
            value: "contacts",
            label: t("client.contacts"),
            count: client.contacts.length,
            content: (
              <Card
                padding="none"
                title={t("client.contacts")}
                actions={
                  canWrite ? (
                    <Button
                      data-guide="clients.contact-new"
                      size="sm"
                      iconLeft={<Plus />}
                      onClick={() => setOpen({ kind: "addContact" })}
                    >
                      {t("contact.new")}
                    </Button>
                  ) : undefined
                }
              >
                {client.contacts.length === 0 ? (
                  <EmptyState title={t("contact.empty")} />
                ) : (
                  <ul className="mt-3 divide-y divide-border border-t border-border">
                    {client.contacts.map((c) => (
                      <li key={c.id} className={rowClass}>
                        <div className="flex min-w-0 flex-col">
                          <span className="font-medium text-text">{c.fullName}</span>
                          <span className={muted}>
                            {[c.position, c.phone, c.email].filter(Boolean).join(" · ") || "—"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {c.receivesDocuments ? <Badge>{t("contact.getsDocuments")}</Badge> : null}
                          {canWrite ? (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setOpen({ kind: "editContact", contact: c })}
                              >
                                {t("form.edit")}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setOpen({ kind: "archiveContact", contact: c })}
                              >
                                {t("form.remove")}
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ),
          },
        ]}
      />

      <Card title={t("client.details")}>
        <DescriptionList
          columns={2}
          items={[
            { label: t("client.legalName"), value: client.legalName, wide: true },
            { label: t("client.shortName"), value: client.shortName ?? "—" },
            { label: t("client.legalForm"), value: client.legalForm ?? "—" },
            {
              label: t("client.idno"),
              value: client.idno ? <span className="numeric">{client.idno}</span> : "—",
            },
            { label: t("client.vatPayerCode"), value: client.vatPayerCode ?? "—" },
            { label: t("client.email"), value: client.email ?? "—" },
            { label: t("client.phone"), value: client.phone ?? "—" },
            {
              label: t("client.documentLocale"),
              value: t(`client.locales.${client.documentLocale}`),
            },
            { label: t("client.externalRef"), value: client.externalRef ?? "—" },
            ...(client.notes
              ? [{ label: t("client.notes"), value: client.notes, wide: true }]
              : []),
          ]}
        />
      </Card>

      {registerPanel}

      {open?.kind === "editClient" ? (
        <SchemaFormDrawer<{ warnings?: string[] }>
          open
          onOpenChange={close}
          formId="edit-client"
          title={t("client.edit")}
          schema={updateClientSchema}
          defaults={clientDefaults({
            clientId: client.id,
            // Optimistic check: an edit made meanwhile refuses this one (stale_client).
            expectedUpdatedAt: client.updatedAt,
            legalName: client.legalName,
            shortName: client.shortName ?? "",
            legalForm: client.legalForm ?? "",
            idno: client.idno ?? "",
            vatPayerCode: client.vatPayerCode ?? "",
            legalAddress: client.legalAddress,
            email: client.email ?? "",
            phone: client.phone ?? "",
            documentLocale: client.documentLocale,
            externalRef: client.externalRef ?? "",
            notes: client.notes ?? "",
          })}
          fields={clientFields(t)}
          action={updateClientAction}
          success={t("client.saved")}
          onDone={idnoWarning}
        />
      ) : null}
      <ConfirmDialog
        guideId="clients.archive-yes"
        open={open?.kind === "archiveClient"}
        onOpenChange={close}
        title={t("client.archiveTitle")}
        description={t("client.archiveBody")}
        confirmLabel={t("client.archive")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          await run(() => archiveClientAction({ id: client.id, reason }), t("client.archivedDone"));
          router.push("/register/clients");
        }}
      />
      {open?.kind === "addBuilding" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="add-building"
          title={t("building.new")}
          schema={createBuildingSchema}
          defaults={{
            clientId: client.id,
            type: "residential",
            addressLine: "",
            locality: "Chișinău",
            district: "",
            name: "",
          }}
          fields={buildingFields(t, true)}
          action={createBuildingAction}
          success={t("building.created")}
        />
      ) : null}
      {open?.kind === "editBuilding" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="edit-building"
          title={t("building.edit")}
          schema={updateBuildingSchema}
          defaults={{
            buildingId: open.building.id,
            addressLine: open.building.addressLine,
            locality: open.building.locality,
            district: open.building.district ?? "",
            name: open.building.name ?? "",
          }}
          fields={buildingFields(t, false)}
          action={updateBuildingAction}
          success={t("building.saved")}
        />
      ) : null}
      {open?.kind === "setType" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="set-building-type"
          title={t("building.setType")}
          intro={t("building.setTypeIntro")}
          schema={setBuildingTypeSchema}
          defaults={{
            buildingId: open.building.id,
            type: open.building.type === "residential" ? "commercial" : "residential",
            reason: "",
          }}
          fields={[
            buildingFields(t, true)[0]!,
            { name: "reason", label: t("form.reason"), kind: "textarea", required: true },
          ]}
          action={setBuildingType}
          success={t("building.typeChanged")}
        />
      ) : null}
      {open?.kind === "addElevator" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="add-elevator"
          title={t("elevator.new")}
          description={open.building.addressLine}
          intro={t("elevator.codeIntro")}
          schema={createElevatorSchema}
          defaults={elevatorDefaults({ buildingId: open.building.id })}
          fields={elevatorFields(t, false)}
          action={createElevatorAction}
          success={t("elevator.created")}
        />
      ) : null}
      {open?.kind === "addContract" ? (
        <SchemaFormDrawer<{ id: string }>
          open
          onOpenChange={close}
          formId="add-contract"
          title={t("contract.new")}
          schema={createContractSchema}
          defaults={{
            clientId: client.id,
            number: "",
            signedOn: null,
            kind: "servicing",
            validFrom: null,
            validUntil: null,
            paymentTermsDays: 15,
            idleFeePolicy: "pro_rata_calendar_days",
          }}
          fields={contractFields(t, true)}
          action={createContractAction}
          success={t("contract.created")}
          onDone={(v) => router.push(`/register/contracts/${v.id}`)}
        />
      ) : null}
      {open?.kind === "addBank" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="add-bank"
          title={t("bank.new")}
          schema={addBankAccountSchema}
          defaults={{ clientId: client.id, iban: "", bankBic: "", isPrimary: false }}
          fields={bankAccountFields(t)}
          action={addBankAccountAction}
          success={t("bank.created")}
        />
      ) : null}
      <ConfirmDialog
        open={open?.kind === "archiveBank"}
        onOpenChange={close}
        title={t("bank.removeTitle")}
        description={open?.kind === "archiveBank" ? open.account.iban : undefined}
        confirmLabel={t("form.remove")}
        tone="danger"
        onConfirm={async () => {
          if (open?.kind !== "archiveBank") return;
          await run(
            () => archiveBankAccountAction({ bankAccountId: open.account.id }),
            t("bank.removed"),
          );
        }}
      />
      {open?.kind === "addContact" || open?.kind === "editContact" ? (
        <SchemaFormDrawer<unknown>
          open
          onOpenChange={close}
          formId="contact"
          title={open.kind === "addContact" ? t("contact.new") : t("contact.edit")}
          schema={open.kind === "addContact" ? addContactSchema : updateContactSchema}
          defaults={
            open.kind === "addContact"
              ? {
                  clientId: client.id,
                  fullName: "",
                  position: "",
                  phone: "",
                  email: "",
                  receivesDocuments: false,
                }
              : {
                  contactId: open.contact.id,
                  fullName: open.contact.fullName,
                  position: open.contact.position ?? "",
                  phone: open.contact.phone ?? "",
                  email: open.contact.email ?? "",
                  receivesDocuments: open.contact.receivesDocuments,
                }
          }
          fields={contactFields(t)}
          action={(v) =>
            open.kind === "addContact" ? addContactAction(v) : updateContactAction(v)
          }
          success={t("contact.saved")}
        />
      ) : null}
      <ConfirmDialog
        open={open?.kind === "archiveContact"}
        onOpenChange={close}
        title={t("contact.removeTitle")}
        description={open?.kind === "archiveContact" ? open.contact.fullName : undefined}
        confirmLabel={t("form.remove")}
        tone="danger"
        onConfirm={async () => {
          if (open?.kind !== "archiveContact") return;
          await run(
            () => archiveContactAction({ contactId: open.contact.id }),
            t("contact.removed"),
          );
        }}
      />
    </>
  );
}
