"use client";

import { CheckCheck, MapPin, MapPinned, Move, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  EmptyState,
  type MapStyleUrls,
  MapView,
  useActionRunner,
  useToast,
} from "@/ui";

import { markLocationCheckedAction } from "../actions";
import { googleMapsLink } from "../engine/map-link";
import { PinEditor } from "./pin-editor";

export interface BuildingLocation {
  lat: number;
  lon: number;
  source: string | null;
  precision: string | null;
  accuracyM: number | null;
  checked: boolean;
}

/**
 * The small map on a lift's page (ADR-071): where its building is, whether
 * the pin was checked, and for `register.location.write` setting, moving and
 * confirming it.
 */
export function LocationCard({
  elevatorId,
  buildingId,
  label,
  location,
  stopped,
  styles,
  canWrite,
}: {
  elevatorId: string;
  buildingId: string;
  label: string;
  location: BuildingLocation | null;
  stopped: boolean;
  styles: MapStyleUrls;
  canWrite: boolean;
}) {
  const t = useTranslations("register.map");
  const run = useActionRunner();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  // Phones open the share sheet (Telegram, Viber...); elsewhere the link is copied.
  const share = (loc: BuildingLocation) => {
    let url: string;
    try {
      url = googleMapsLink(loc.lat, loc.lon);
    } catch {
      toast.add({ tone: "danger", title: t("copyFailed") });
      return;
    }
    if (typeof navigator.share === "function") {
      navigator.share({ title: label, url }).catch(() => undefined);
      return;
    }
    // `navigator.clipboard` is missing outside a secure context: the catch covers that too.
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(url))
      .then(() => toast.add({ tone: "success", title: t("linkCopied") }))
      .catch(() => toast.add({ tone: "danger", title: t("copyFailed"), description: url }));
  };

  const check = async () => {
    setBusy(true);
    try {
      await run(() => markLocationCheckedAction({ elevatorId }), t("pinChecked"));
    } catch {
      // Already shown.
    } finally {
      setBusy(false);
    }
  };

  const actions = (
    <div className="flex flex-wrap gap-2">
      {location ? (
        <Link
          href={`/register/map?building=${buildingId}`}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <MapPinned aria-hidden />
          {t("openOnMap")}
        </Link>
      ) : null}
      {location ? (
        <Button variant="ghost" size="sm" iconLeft={<Share2 />} onClick={() => share(location)}>
          {t("share")}
        </Button>
      ) : null}
      {canWrite && location && !location.checked ? (
        <Button
          variant="secondary"
          size="sm"
          iconLeft={<CheckCheck />}
          loading={busy}
          onClick={() => void check()}
        >
          {t("markChecked")}
        </Button>
      ) : null}
      {canWrite ? (
        <Button
          data-guide="location.edit"
          variant="secondary"
          size="sm"
          iconLeft={location ? <Move /> : <MapPin />}
          onClick={() => setEditing(true)}
        >
          {location ? t("movePin") : t("setOnMap")}
        </Button>
      ) : null}
    </div>
  );

  const state = stopped ? "stopped" : location?.checked ? "working" : "unchecked";

  return (
    <Card title={t("location")} actions={actions} className="xl:col-span-2">
      {location ? (
        <div className="flex flex-col gap-3">
          <MapView
            label={t("buildingMap", { address: label })}
            styles={styles}
            height={240}
            pins={[{ id: buildingId, lat: location.lat, lon: location.lon, state, label }]}
            selectedId={buildingId}
          />
          <div className="flex flex-wrap items-center gap-2 text-secondary text-text-muted">
            <Badge tone={location.checked ? "success" : "neutral"}>
              {location.checked ? t("checked") : t("notChecked")}
            </Badge>
            {location.source ? <span>{t(`sources.${location.source}` as never)}</span> : null}
            {location.precision && location.precision !== "exact" ? (
              <span>{t(`precisions.${location.precision}` as never)}</span>
            ) : null}
            {location.accuracyM !== null ? (
              <span>{t("accuracy", { m: location.accuracyM })}</span>
            ) : null}
          </div>
        </div>
      ) : (
        <EmptyState icon={MapPin} title={t("noLocation")} description={t("noLocationBody")} />
      )}
      {editing ? (
        <PinEditor
          open
          onOpenChange={setEditing}
          target={{ elevatorId }}
          initial={location ? { lat: location.lat, lon: location.lon } : null}
          styles={styles}
          title={location ? t("movePin") : t("setOnMap")}
        />
      ) : null}
    </Card>
  );
}
