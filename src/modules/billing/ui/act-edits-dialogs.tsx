"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import type { ActionResult } from "@/platform/action";
import type { IsoDate } from "@/platform/dates";
import {
  Alert,
  Button,
  callAction,
  DateInput,
  Dialog,
  Field,
  Input,
  MoneyInput,
  SearchCombobox,
  Select,
  Tabs,
} from "@/ui";

import { ACT_ELEVATOR_KINDS, type ActEditInput, type NewBuilding, sameAddress } from "../act-edits";
import { lastDayBefore } from "../act-edits-model";
import { newEditId } from "./act-grid-row";

/** An elevator of the act's client, found in the register. */
export interface FoundElevator {
  id: string;
  code: string;
  address: string;
  contractNumber: string | null;
}
export interface ClientBuilding {
  id: string;
  address: string;
}
export type FindBuildings = (values: unknown) => Promise<ActionResult<ClientBuilding[]>>;
export type FindElevators = (values: unknown) => Promise<ActionResult<FoundElevator[]>>;

export function RemoveElevatorDialog({
  code,
  month,
  onClose,
  onRemove,
}: {
  code: string;
  month: string;
  onClose: () => void;
  onRemove: (lastDay: string) => void;
}) {
  const t = useTranslations("billing.actEdits.removeDialog");
  const [lastDay, setLastDay] = useState<IsoDate | null>(lastDayBefore(month) as IsoDate);
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title", { code })}
      description={t("description")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={lastDay === null}
            onClick={() => lastDay && onRemove(lastDay)}
          >
            {t("confirm")}
          </Button>
        </>
      }
    >
      <Field label={t("lastDay")} hint={t("lastDayHint")} required>
        {(control) => <DateInput {...control} value={lastDay} onChange={setLastDay} />}
      </Field>
    </Dialog>
  );
}

const NEW_BUILDING = "new";
type UnitAdd = Extract<ActEditInput, { kind: "unit_add" }>;

/** Adds an elevator of the register, or a new one in one of the client's buildings. */
export function AddElevatorDialog({
  client,
  clientId,
  month,
  buildings: onActs,
  typed,
  find,
  findBuildings,
  onClose,
  onAdd,
}: {
  client: string;
  clientId: string;
  month: string;
  /** Those of the client's acts, until all of its buildings are loaded. */
  buildings: readonly ClientBuilding[];
  /** New buildings already typed on this act. */
  typed: readonly NewBuilding[];
  find: FindElevators;
  findBuildings: FindBuildings;
  onClose: () => void;
  onAdd: (edit: UnitAdd) => void;
}) {
  const t = useTranslations("billing.actEdits.addDialog");
  const kinds = useTranslations("register.elevator.kinds");
  const [mode, setMode] = useState<"register" | "new">("register");
  const [found, setFound] = useState<FoundElevator | null>(null);
  const types = useTranslations("billing.actEdits.types");
  const errors = useTranslations("errors");
  const [loaded, setLoaded] = useState<readonly ClientBuilding[] | null>(null);
  const buildings = loaded ?? onActs;
  /** A building's id, "typed:0" for one typed before, or NEW_BUILDING. */
  const [chosen, setChosen] = useState<string>(onActs[0]?.id ?? NEW_BUILDING);
  const [building, setBuilding] = useState<NewBuilding>({
    type: "residential",
    addressLine: "",
    locality: "Chișinău",
  });
  useEffect(() => {
    let left = false;
    void callAction(() => findBuildings({ clientId })).then((result) => {
      if (!left && result.ok) setLoaded(result.data);
    });
    return () => {
      left = true;
    };
  }, [clientId, findBuildings]);
  // One building typed for two elevators is one choice.
  const once = typed.flatMap((b, i) =>
    typed.findIndex((o) => sameAddress(o, b)) === i ? [{ b, i }] : [],
  );
  const before = once.map(({ b, i }) => ({
    value: `typed:${i}`,
    label: `${b.addressLine}, ${b.locality}`,
    building: b,
  }));
  const newBuilding =
    chosen === NEW_BUILDING ? building : before.find((b) => b.value === chosen)?.building;
  const placed =
    !newBuilding || (newBuilding.addressLine.trim() !== "" && newBuilding.locality.trim() !== "");
  const [kind, setKind] = useState<(typeof ACT_ELEVATOR_KINDS)[number]>("passenger_elevator");
  const [registrationNo, setRegistrationNo] = useState("");
  const [from, setFrom] = useState<IsoDate | null>(`${month}-01` as IsoDate);
  const [fee, setFee] = useState<bigint | null>(null);
  /** Pressed with something missing: the fields say what. */
  const [pressed, setPressed] = useState(false);
  const missing = (value: unknown) => (pressed && !value ? errors("required") : undefined);

  const add = () => {
    const chosenElevator = mode === "register" ? found !== null : placed;
    if (from === null || fee === null || !chosenElevator) return setPressed(true);
    const newElevator =
      mode === "new"
        ? {
            buildingId: newBuilding ? null : chosen,
            newBuilding: newBuilding ?? null,
            kind,
            registrationNo: registrationNo.trim() || null,
          }
        : null;
    onAdd({
      id: newEditId(),
      kind: "unit_add",
      elevatorId: newElevator ? null : (found?.id ?? null),
      newElevator,
      coverageFrom: from,
      feeBani: String(fee),
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title")}
      description={client}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={add}>{t("confirm")}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-field">
        <Tabs
          value={mode}
          onValueChange={(value) => setMode(value as typeof mode)}
          items={[
            {
              value: "register",
              label: t("register"),
              content: (
                <div className="flex flex-col gap-field pt-3">
                  <Field
                    label={t("elevator")}
                    hint={t("elevatorHint")}
                    error={missing(found)}
                    required
                  >
                    {({ id, "aria-describedby": describedBy }) => (
                      <SearchCombobox<FoundElevator>
                        id={id}
                        aria-describedby={describedBy}
                        load={async (q) => {
                          const result = await callAction(() => find({ q, clientId }));
                          if (!result.ok) throw new Error(result.problem.code);
                          return result.data;
                        }}
                        toOption={(e) => ({
                          key: e.id,
                          label: `${e.code}, ${e.address}`,
                          hint: e.contractNumber ?? undefined,
                        })}
                        onSelect={setFound}
                      />
                    )}
                  </Field>
                  {found?.contractNumber ? (
                    <Alert tone="warning">{t("moves", { number: found.contractNumber })}</Alert>
                  ) : null}
                </div>
              ),
            },
            {
              value: "new",
              label: t("new"),
              content: (
                <div className="flex flex-col gap-field pt-3">
                  <Field label={t("building")} required>
                    {(control) => (
                      <Select
                        {...control}
                        value={chosen}
                        onChange={(value) => value && setChosen(value)}
                        options={[
                          { value: NEW_BUILDING, label: t("newBuilding") },
                          ...before.map(({ value, label }) => ({ value, label })),
                          ...buildings.map((b) => ({ value: b.id, label: b.address })),
                        ]}
                      />
                    )}
                  </Field>
                  {chosen === NEW_BUILDING ? (
                    <>
                      <Field
                        label={t("address")}
                        hint={t("addressHint")}
                        error={missing(building.addressLine.trim())}
                        required
                      >
                        {(control) => (
                          <Input
                            {...control}
                            maxLength={300}
                            value={building.addressLine}
                            onChange={(e) =>
                              setBuilding({ ...building, addressLine: e.target.value })
                            }
                          />
                        )}
                      </Field>
                      <Field
                        label={t("locality")}
                        error={missing(building.locality.trim())}
                        required
                      >
                        {(control) => (
                          <Input
                            {...control}
                            maxLength={120}
                            value={building.locality}
                            onChange={(e) => setBuilding({ ...building, locality: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label={t("buildingType")} hint={t("buildingTypeHint")} required>
                        {(control) => (
                          <Select
                            {...control}
                            value={building.type}
                            onChange={(type) => type && setBuilding({ ...building, type })}
                            options={(["commercial", "residential"] as const).map((v) => ({
                              value: v,
                              label: types(v),
                            }))}
                          />
                        )}
                      </Field>
                    </>
                  ) : null}
                  <Field label={t("kind")} required>
                    {(control) => (
                      <Select
                        {...control}
                        value={kind}
                        onChange={(value) => value && setKind(value)}
                        options={ACT_ELEVATOR_KINDS.map((k) => ({ value: k, label: kinds(k) }))}
                      />
                    )}
                  </Field>
                  <Field label={t("registrationNo")}>
                    {(control) => (
                      <Input
                        {...control}
                        maxLength={60}
                        value={registrationNo}
                        onChange={(e) => setRegistrationNo(e.target.value)}
                      />
                    )}
                  </Field>
                </div>
              ),
            },
          ]}
        />
        <Field label={t("from")} error={missing(from)} required>
          {(control) => <DateInput {...control} value={from} onChange={setFrom} />}
        </Field>
        <Field label={t("fee")} error={missing(fee !== null)} required>
          {(control) => <MoneyInput {...control} value={fee} onChange={setFee} />}
        </Field>
      </div>
    </Dialog>
  );
}

export type BulkChange =
  | { kind: "price"; feeBani: bigint }
  | { kind: "percent"; percent: string }
  | { kind: "type"; type: "commercial" | "residential" };

/** One change for every ticked act. */
export function BulkDialog({
  count,
  onClose,
  onApply,
}: {
  count: number;
  onClose: () => void;
  /** False when the change can't be read. */
  onApply: (change: BulkChange) => boolean;
}) {
  const t = useTranslations("billing.actEdits.bulkDialog");
  const types = useTranslations("billing.actEdits.types");
  const [kind, setKind] = useState<BulkChange["kind"]>("price");
  const [fee, setFee] = useState<bigint | null>(null);
  const [percent, setPercent] = useState("");
  const [type, setType] = useState<"commercial" | "residential">("commercial");
  const [wrong, setWrong] = useState(false);

  const apply = () => {
    const change: BulkChange | null =
      kind === "price"
        ? fee === null
          ? null
          : { kind, feeBani: fee }
        : kind === "percent"
          ? { kind, percent }
          : { kind, type };
    if (change === null || !onApply(change)) setWrong(true);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title", { count })}
      description={t("description")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={apply}>{t("confirm")}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-field">
        <Field label={t("what")} required>
          {(control) => (
            <Select
              {...control}
              value={kind}
              onChange={(value) => {
                if (value) setKind(value);
                setWrong(false);
              }}
              options={(["price", "percent", "type"] as const).map((k) => ({
                value: k,
                label: t(`kinds.${k}`),
              }))}
            />
          )}
        </Field>
        {kind === "price" ? (
          <Field label={t("price")} error={wrong ? t("wrong") : undefined} required>
            {(control) => <MoneyInput {...control} value={fee} onChange={setFee} />}
          </Field>
        ) : kind === "percent" ? (
          <Field
            label={t("percent")}
            hint={t("percentHint")}
            error={wrong ? t("wrong") : undefined}
            required
          >
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
            )}
          </Field>
        ) : (
          <Field label={t("type")} required>
            {(control) => (
              <Select
                {...control}
                value={type}
                onChange={(value) => value && setType(value)}
                options={(["commercial", "residential"] as const).map((v) => ({
                  value: v,
                  label: types(v),
                }))}
              />
            )}
          </Field>
        )}
      </div>
    </Dialog>
  );
}
