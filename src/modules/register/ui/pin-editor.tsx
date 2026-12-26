"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Dialog,
  LocationPicker,
  type LatLon,
  type MapStyleUrls,
  useActionRunner,
} from "@/ui";

import { setLocationAction } from "../actions";

/**
 * Places or moves a building's pin on a map (ADR-071), from the map page or
 * a lift's page. Saving applies at once: there is no approval step.
 */
export function PinEditor({
  open,
  onOpenChange,
  target,
  initial,
  styles,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: { buildingId: string } | { elevatorId: string };
  initial: LatLon | null;
  styles: MapStyleUrls;
  title: string;
}) {
  const t = useTranslations("register.map");
  const run = useActionRunner();
  const [point, setPoint] = useState<LatLon | null>(initial);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!point) return;
    setBusy(true);
    try {
      await run(
        () => setLocationAction({ ...target, lat: point.lat, lon: point.lon, source: "manual" }),
        t("pinSaved"),
      );
      onOpenChange(false);
    } catch {
      // The problem was already shown; the dialog stays open.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={title}
      description={t("pickHint")}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-secondary text-text-muted tabular-nums">
            {point ? `${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}` : t("noLocation")}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              {t("cancel")}
            </Button>
            <Button
              data-guide="location.save"
              onClick={() => void save()}
              loading={busy}
              disabled={!point}
            >
              {t("savePin")}
            </Button>
          </div>
        </div>
      }
    >
      <LocationPicker
        value={point}
        onChange={setPoint}
        label={t("pickLabel")}
        styles={styles}
        height={420}
      />
    </Dialog>
  );
}
