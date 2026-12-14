"use client";

import { LocateFixed, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { distanceM, insideMoldova } from "@/modules/register/engine/location";
import { setLocationAction } from "@/modules/register/actions";
import type { BuildingLocation } from "@/modules/register/ui/location-card";
import {
  Alert,
  Badge,
  Button,
  FoldCard,
  ConfirmDialog,
  type MapStyleUrls,
  MapView,
  useActionRunner,
} from "@/ui";

import { type PhonePosition, PositionError, phonePosition } from "./position";

/** Above this the phone's fix is too rough to trust without a second look. */
const ROUGH_ACCURACY_M = 100;

/**
 * The building's pin on the phone page of a lift (ADR-071), with "I'm here":
 * the technician stands at the entrance, the phone reports where it is, and
 * after one confirmation the pin moves there at once (no approval step).
 */
export function FieldLocationCard({
  elevatorId,
  label,
  location,
  stopped,
  styles,
  canWrite,
}: {
  elevatorId: string;
  label: string;
  location: BuildingLocation | null;
  stopped: boolean;
  styles: MapStyleUrls;
  canWrite: boolean;
}) {
  const t = useTranslations("field.location");
  const tm = useTranslations("register.map");
  const run = useActionRunner();
  const [locating, setLocating] = useState(false);
  const [here, setHere] = useState<PhonePosition | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const locate = async () => {
    setLocating(true);
    setProblem(null);
    try {
      const position = await phonePosition();
      if (!insideMoldova(position.lat, position.lon)) setProblem(t("outside"));
      else setHere(position);
    } catch (error) {
      setProblem(t(`problems.${error instanceof PositionError ? error.problem : "unavailable"}`));
    } finally {
      setLocating(false);
    }
  };

  const moveBy = here && location ? Math.round(distanceM(location, here)) : null;
  const state = stopped ? "stopped" : location?.checked ? "working" : "unchecked";

  return (
    <FoldCard title={tm("location")}>
      <div className="flex flex-col gap-3">
        {location ? (
          <>
            <MapView
              label={tm("buildingMap", { address: label })}
              styles={styles}
              height={200}
              pins={[{ id: elevatorId, lat: location.lat, lon: location.lon, state, label }]}
              you={
                here
                  ? { lat: here.lat, lon: here.lon, accuracyM: here.accuracyM ?? undefined }
                  : null
              }
            />
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={location.checked ? "success" : "neutral"}>
                {location.checked ? tm("checked") : tm("notChecked")}
              </Badge>
              {location.source ? (
                <span className="text-secondary text-text-muted">
                  {tm(`sources.${location.source}` as never)}
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <p className="flex items-center gap-2 text-body text-text-muted">
            <MapPin aria-hidden className="size-4" />
            {tm("noLocation")}
          </p>
        )}
        {problem ? <Alert tone="warning">{problem}</Alert> : null}
        {canWrite ? (
          <Button
            variant="secondary"
            size="lg"
            iconLeft={<LocateFixed />}
            loading={locating}
            onClick={() => void locate()}
          >
            {t("imHere")}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={here !== null}
        onOpenChange={(open) => (open ? undefined : setHere(null))}
        title={t("confirmTitle")}
        description={[
          here?.accuracyM != null ? t("accuracy", { m: here.accuracyM }) : t("accuracyUnknown"),
          here?.accuracyM != null && here.accuracyM > ROUGH_ACCURACY_M ? t("rough") : null,
          moveBy !== null ? t("moveBy", { m: moveBy }) : null,
        ]
          .filter(Boolean)
          .join(" ")}
        confirmLabel={t("confirm")}
        onConfirm={async () => {
          if (!here) return;
          await run(
            () =>
              setLocationAction({
                elevatorId,
                lat: here.lat,
                lon: here.lon,
                source: "field",
                ...(here.accuracyM !== null ? { accuracyM: here.accuracyM } : {}),
              }),
            tm("pinSaved"),
          );
          setHere(null);
        }}
      />
    </FoldCard>
  );
}
