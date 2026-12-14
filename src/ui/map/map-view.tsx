"use client";
/*
 * Public map components (ADR-071). MapLibre is loaded on the client only
 * (next/dynamic, ssr:false) and only on pages that show a map. Pages pass the
 * style URLs from `@/platform/map` and render their own accessible list of
 * the same lifts beside the map, so nothing is pointer- or colour-only.
 */
import dynamic from "next/dynamic";

import type { LocationPickerProps, MapViewProps } from "./types";

function Placeholder({ height }: { height: number }) {
  return (
    <div
      aria-hidden="true"
      className="w-full animate-pulse rounded-md border border-border bg-surface-muted"
      style={{ height }}
    />
  );
}

const MapViewImpl = dynamic(() => import("./adapter").then((m) => m.MapViewImpl), {
  ssr: false,
  loading: () => <Placeholder height={480} />,
});

const LocationPickerImpl = dynamic(() => import("./adapter").then((m) => m.LocationPickerImpl), {
  ssr: false,
  loading: () => <Placeholder height={320} />,
});

/** Lifts as pins, clustered when zoomed out; click a pin to select it. */
export function MapView(props: MapViewProps) {
  return <MapViewImpl {...props} />;
}

/** One draggable marker; click or drag to choose a location. */
export function LocationPicker(props: LocationPickerProps) {
  return <LocationPickerImpl {...props} />;
}
