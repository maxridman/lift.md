"use client";

import { ChevronRight, LocateFixed } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { Link } from "@/i18n/navigation";
import { nearestBuildings } from "@/modules/register/engine/map-filter";
import type { MapBuilding } from "@/modules/register";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  FieldLayout,
  type MapPin,
  type MapStyleUrls,
  MapView,
} from "@/ui";

import { type PhonePosition, PositionError, phonePosition } from "./position";

const SHOWN = 10;

/**
 * "Lifts near me" (ADR-071): the map of pinned buildings around the phone,
 * and the nearest ones as a list with their distance. The position is read
 * as the page opens (Max 2026-12-14: no second tap) and again on "Find me";
 * the map moves to it.
 */
export function NearbyScreen({
  buildings,
  stoppedIds,
  styles,
}: {
  buildings: readonly MapBuilding[];
  stoppedIds: readonly string[];
  styles: MapStyleUrls;
}) {
  const t = useTranslations("field.nearby");
  const tl = useTranslations("field.location");
  const tm = useTranslations("register.map");
  const stopped = useMemo(() => new Set(stoppedIds), [stoppedIds]);
  const [here, setHere] = useState<PhonePosition | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const isStopped = (b: MapBuilding) => b.elevators.some((e) => stopped.has(e.id));
  const pins: MapPin[] = useMemo(
    () =>
      buildings.map((b) => ({
        id: b.id,
        lat: b.lat,
        lon: b.lon,
        state: b.elevators.some((e) => stopped.has(e.id))
          ? "stopped"
          : b.checked
            ? "working"
            : "unchecked",
        label: `${b.addressLine}, ${b.locality}`,
      })),
    [buildings, stopped],
  );
  const nearest = here ? nearestBuildings(buildings, here, SHOWN) : [];

  const find = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setHere(await phonePosition());
    } catch (error) {
      setProblem(tl(`problems.${error instanceof PositionError ? error.problem : "unavailable"}`));
    } finally {
      setBusy(false);
    }
  };

  // Once per page, also under a development double mount.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void find();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const distance = (m: number) =>
    m < 1000 ? t("metres", { m }) : t("km", { km: (m / 1000).toFixed(1) });

  return (
    <FieldLayout
      title={t("title")}
      backHref="/m"
      stickyActions={
        <Button size="lg" iconLeft={<LocateFixed />} loading={busy} onClick={() => void find()}>
          {busy ? t("finding") : t("findMe")}
        </Button>
      }
    >
      {buildings.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <MapView
            label={tm("mapLabel")}
            styles={styles}
            pins={pins}
            height={320}
            followYou
            you={
              here ? { lat: here.lat, lon: here.lon, accuracyM: here.accuracyM ?? undefined } : null
            }
          />
        </Card>
      )}
      {problem ? <Alert tone="warning">{problem}</Alert> : null}
      {here ? (
        <Card title={t("nearest")}>
          <ul className="-mx-2 flex flex-col">
            {nearest.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/m/elevators/${b.elevators[0]!.id}`}
                  className="focus-visible:outline-focus flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-surface-hover focus-visible:outline-2"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-text">{b.addressLine}</span>
                    <span className="truncate text-secondary text-text-muted">
                      {b.elevators.map((e) => e.code).join(", ")} · {b.clientName}
                    </span>
                  </span>
                  {isStopped(b) ? <Badge tone="danger">{tm("states.stopped")}</Badge> : null}
                  <span className="shrink-0 text-secondary text-text-muted tabular-nums">
                    {distance(b.distanceM)}
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : buildings.length > 0 ? (
        <p className="text-body text-text-muted">{t("hint")}</p>
      ) : null}
    </FieldLayout>
  );
}
