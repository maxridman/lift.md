"use client";

import { CheckCheck, MapPin, Move, SearchCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  type MapPin as Pin,
  type MapStyleUrls,
  MapView,
  PageHeader,
  Select,
  Switch,
  useActionRunner,
} from "@/ui";

import { markLocationCheckedAction, requestPinLookupAction } from "../actions";
import { countByState, filterMapBuildings, type PinState, pinState } from "../engine/map-filter";
import type { MapBuilding } from "../service/locations";
import { PinEditor } from "./pin-editor";

const linkClass = "text-text underline underline-offset-4 hover:text-primary";
const STATES: readonly PinState[] = ["working", "stopped", "unchecked"];
const DOT: Record<PinState, string> = {
  working: "bg-primary-solid",
  stopped: "bg-danger-solid",
  unchecked: "bg-text-subtle",
};

/**
 * Register > Map (ADR-071): every pinned building, blue when its lifts work,
 * red when one is stopped today, grey when nobody has checked the pin. Filters
 * narrow the map and the list under it, which is the same content for screen
 * readers and keyboards. Holders of `register.location.write` move and
 * confirm pins and start "Find missing pins".
 */
export function MapScreen({
  buildings,
  unpinned,
  stoppedIds,
  myElevatorIds,
  styles,
  canWrite,
  initialSelected,
}: {
  buildings: readonly MapBuilding[];
  unpinned: number;
  stoppedIds: readonly string[];
  myElevatorIds: readonly string[] | null;
  styles: MapStyleUrls;
  canWrite: boolean;
  initialSelected: string | null;
}) {
  const t = useTranslations("register.map");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const stopped = useMemo(() => new Set(stoppedIds), [stoppedIds]);
  const mine = useMemo(() => (myElevatorIds ? new Set(myElevatorIds) : null), [myElevatorIds]);
  const [q, setQ] = useState("");
  const [state, setState] = useState<PinState | null>(null);
  const [locality, setLocality] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(
    buildings.some((b) => b.id === initialSelected) ? initialSelected : null,
  );
  const [moving, setMoving] = useState(false);
  const [lookup, setLookup] = useState(false);
  const [busy, setBusy] = useState(false);

  const localities = useMemo(
    () => [...new Set(buildings.map((b) => b.locality))].sort((a, b) => a.localeCompare(b, "ro")),
    [buildings],
  );
  const shown = useMemo(
    () =>
      filterMapBuildings(buildings, stopped, {
        q,
        state,
        locality,
        elevatorIds: onlyMine ? mine : null,
      }),
    [buildings, stopped, q, state, locality, onlyMine, mine],
  );
  const counts = useMemo(() => countByState(buildings, stopped), [buildings, stopped]);
  const pins: Pin[] = useMemo(
    () =>
      shown.map((b) => ({
        id: b.id,
        lat: b.lat,
        lon: b.lon,
        state: pinState(b, stopped),
        label: `${b.addressLine}, ${b.locality}`,
      })),
    [shown, stopped],
  );
  const selected = buildings.find((b) => b.id === selectedId) ?? null;

  const check = async (buildingId: string) => {
    setBusy(true);
    try {
      await run(() => markLocationCheckedAction({ buildingId }), t("pinChecked"));
    } catch {
      // Already shown.
    } finally {
      setBusy(false);
    }
  };

  const findMissing =
    canWrite && unpinned > 0 ? (
      <Button
        data-guide="map.missing"
        variant="secondary"
        iconLeft={<SearchCheck />}
        onClick={() => setLookup(true)}
      >
        {t("findMissing", { count: unpinned })}
      </Button>
    ) : null;

  return (
    <>
      <PageHeader
        title={t("title")}
        breadcrumbs={[{ label: tn("groupRegister") }, { label: t("title") }]}
        meta={unpinned > 0 ? <span>{t("unpinned", { count: unpinned })}</span> : undefined}
        actions={findMissing}
      />
      <>
        <div className="flex flex-wrap items-end gap-3">
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("search")}
            aria-label={t("search")}
            className="w-72 max-w-full"
          />
          <Select<PinState | "all">
            aria-label={t("stateFilter")}
            value={state ?? "all"}
            onChange={(v) => setState(!v || v === "all" ? null : v)}
            options={[
              { value: "all", label: t("allStates") },
              ...STATES.map((s) => ({ value: s, label: t(`states.${s}`) })),
            ]}
            className="w-48"
          />
          {localities.length > 1 ? (
            <Select
              aria-label={t("locality")}
              value={locality ?? "all"}
              onChange={(v) => setLocality(!v || v === "all" ? null : v)}
              options={[
                { value: "all", label: t("allLocalities") },
                ...localities.map((l) => ({ value: l, label: l })),
              ]}
              className="w-48"
            />
          ) : null}
          {mine ? (
            <Switch
              label={t("onlyMine")}
              checked={onlyMine}
              onCheckedChange={(v: boolean) => setOnlyMine(v)}
            />
          ) : null}
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <Card padding="none" className="overflow-hidden xl:col-span-2">
            <MapView
              label={t("mapLabel")}
              styles={styles}
              pins={pins}
              selectedId={selectedId}
              onSelect={setSelectedId}
              fitKey={locality}
              height={560}
            />
          </Card>
          <div className="flex flex-col gap-4">
            {buildings.length === 0 ? (
              <Card>
                <EmptyState
                  icon={MapPin}
                  title={t("emptyTitle")}
                  description={t("emptyBody")}
                  action={findMissing}
                />
              </Card>
            ) : null}
            <Card title={t("legend")}>
              <ul className="flex flex-col gap-2 text-body">
                {STATES.map((s) => (
                  <li key={s} className="flex items-center gap-2">
                    <span aria-hidden className={`size-3 rounded-full ${DOT[s]}`} />
                    <span className="flex-1">{t(`states.${s}`)}</span>
                    <span className="text-text-muted tabular-nums">{counts[s]}</span>
                  </li>
                ))}
              </ul>
            </Card>
            {selected ? (
              <Card>
                <div className="flex flex-col gap-3 text-body">
                  {canWrite ? (
                    <div className="flex flex-wrap gap-2">
                      {!selected.checked ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          iconLeft={<CheckCheck />}
                          loading={busy}
                          data-guide="map.checked"
                          onClick={() => void check(selected.id)}
                        >
                          {t("markChecked")}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<Move />}
                        data-guide="map.move"
                        onClick={() => setMoving(true)}
                      >
                        {t("movePin")}
                      </Button>
                    </div>
                  ) : null}
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="text-card-title break-words text-text">
                      {selected.addressLine}
                    </h2>
                    <p className="text-secondary text-text-muted">{selected.locality}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={selected.checked ? "success" : "neutral"}>
                      {selected.checked ? t("checked") : t("notChecked")}
                    </Badge>
                    <span className="text-secondary text-text-muted">
                      {t(`sources.${selected.source}` as never)}
                    </span>
                  </div>
                  <Link href={`/register/clients/${selected.clientId}`} className={linkClass}>
                    {selected.clientName}
                  </Link>
                  <ul className="flex flex-col gap-1">
                    {selected.elevators.map((e) => (
                      <li key={e.id} className="flex items-center gap-2">
                        <Link href={`/register/elevators/${e.id}`} className={linkClass}>
                          {e.code}
                        </Link>
                        {e.entrance ? <span className="text-text-muted">{e.entrance}</span> : null}
                        {stopped.has(e.id) ? (
                          <Badge tone="danger">{t("states.stopped")}</Badge>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              </Card>
            ) : (
              <Card>
                <p className="text-body text-text-muted">{t("selectHint")}</p>
              </Card>
            )}
          </div>
        </div>
        <Card title={t("listTitle", { count: shown.length })}>
          {shown.length === 0 ? (
            <p className="text-body text-text-muted">{t("nothingMatches")}</p>
          ) : (
            <ul data-guide="map.list" className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((b) => {
                const s = pinState(b, stopped);
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(b.id)}
                      aria-pressed={b.id === selectedId}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-body hover:bg-surface-muted aria-pressed:bg-surface-muted"
                    >
                      <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${DOT[s]}`} />
                      <span className="min-w-0 flex-1 truncate">
                        {b.addressLine}, {b.locality}
                      </span>
                      <span className="sr-only">{t(`states.${s}`)}</span>
                      <span className="shrink-0 text-secondary text-text-muted">
                        {t("lifts", { count: b.elevators.length })}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </>
      {moving && selected ? (
        <PinEditor
          open
          onOpenChange={setMoving}
          target={{ buildingId: selected.id }}
          initial={{ lat: selected.lat, lon: selected.lon }}
          styles={styles}
          title={t("movePin")}
        />
      ) : null}
      <ConfirmDialog
        guideId="map.missing-yes"
        open={lookup}
        onOpenChange={setLookup}
        title={t("lookupTitle")}
        description={t("lookupBody", { count: unpinned })}
        confirmLabel={t("lookupConfirm")}
        onConfirm={async () => {
          await run(() => requestPinLookupAction(), t("lookupQueued"));
          setLookup(false);
        }}
      />
    </>
  );
}
