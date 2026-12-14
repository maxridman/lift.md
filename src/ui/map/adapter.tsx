"use client";
/*
 * MapLibre GL behind the public MapView and LocationPicker (ADR-071). Loaded
 * only through next/dynamic from ./map-view, so the library never reaches
 * the shared bundle. Colours come from the design tokens at runtime; the
 * worker is served from /map/ (scripts/map-assets.ts) so the CSP can keep
 * worker-src 'self'. The `pmtiles://` protocol reads the self-hosted map
 * file in byte ranges from the app's tiles route (phase 6); its labels follow
 * the page language.
 */
import {
  type ExpressionSpecification,
  type GeoJSONSource,
  getVersion,
  Map as MapLibreMap,
  type MapLayerMouseEvent,
  Marker,
  addProtocol,
  NavigationControl,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Protocol } from "pmtiles";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "../lib/cn";
import { boundsOf, DEFAULT_CENTER, DEFAULT_ZOOM, PIN_STATES, pinsToGeoJson } from "./pins";
import type { LocationPickerProps, MapPinState, MapViewProps, OwnPosition } from "./types";

setWorkerUrl(`/map/maplibre-gl-worker.mjs?v=${getVersion()}`);
addProtocol("pmtiles", new Protocol().tile);

/** The app's own style routes take the label language; other styles are used as given. */
const OWN_STYLE = "/api/v1/map/style/";

type GeoJsonData = Parameters<GeoJSONSource["setData"]>[0];

const SOURCE = "lift-pins";
const YOU_SOURCE = "lift-you";
const ICON_PX = 28;
const ICON_RATIO = 2;
/** Fonts every style we use ships (OpenFreeMap and Protomaps both carry Noto Sans). */
const LABEL_FONT = ["Noto Sans Regular"];

type LoadState = "loading" | "ready" | "failed";

function token(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

interface Palette {
  working: string;
  stopped: string;
  unchecked: string;
  outline: string;
  you: string;
}

function palette(): Palette {
  return {
    working: token("--primary-solid", "#1f4fb8"),
    stopped: token("--danger-solid", "#b81f33"),
    unchecked: token("--text-subtle", "#62666d"),
    outline: "#ffffff",
    you: token("--info", "#1f6fd1"),
  };
}

/**
 * A round pin with a mark inside, so state shows by shape as well as colour:
 * a bar for stopped, a question mark for not checked, a dot for working.
 */
function drawIcon(state: MapPinState, colors: Palette): ImageData {
  const size = ICON_PX * ICON_RATIO;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const c = size / 2;
  ctx.beginPath();
  ctx.arc(c, c, c - 3 * ICON_RATIO, 0, Math.PI * 2);
  ctx.fillStyle = colors[state];
  ctx.fill();
  ctx.lineWidth = 2.5 * ICON_RATIO;
  ctx.strokeStyle = colors.outline;
  ctx.stroke();
  ctx.fillStyle = colors.outline;
  if (state === "stopped") {
    ctx.fillRect(c - 6 * ICON_RATIO, c - 1.75 * ICON_RATIO, 12 * ICON_RATIO, 3.5 * ICON_RATIO);
  } else if (state === "unchecked") {
    ctx.font = `bold ${15 * ICON_RATIO}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("?", c, c + ICON_RATIO);
  } else {
    ctx.beginPath();
    ctx.arc(c, c, 3.5 * ICON_RATIO, 0, Math.PI * 2);
    ctx.fill();
  }
  return ctx.getImageData(0, 0, size, size);
}

function addIcons(map: MapLibreMap, colors: Palette) {
  for (const state of PIN_STATES) {
    const name = `lift-pin-${state}`;
    if (map.hasImage(name)) map.removeImage(name);
    map.addImage(name, drawIcon(state, colors), { pixelRatio: ICON_RATIO });
  }
}

function youData(you: OwnPosition | null | undefined): GeoJsonData {
  return {
    type: "FeatureCollection",
    features: you
      ? [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [you.lon, you.lat] },
            properties: {},
          },
        ]
      : [],
  };
}

function iconSize(selectedId: string | null | undefined): ExpressionSpecification {
  return ["case", ["==", ["get", "id"], selectedId ?? ""], 1.35, 1];
}

function addPinLayers(map: MapLibreMap, props: MapViewProps, colors: Palette) {
  addIcons(map, colors);
  map.addSource(SOURCE, {
    type: "geojson",
    data: pinsToGeoJson(props.pins) as GeoJsonData,
    cluster: true,
    clusterRadius: 44,
    clusterMaxZoom: 15,
    clusterProperties: { stopped: ["+", ["get", "stopped"]] },
  });
  map.addLayer({
    id: "lift-clusters",
    type: "circle",
    source: SOURCE,
    filter: ["has", "point_count"],
    paint: {
      "circle-color": ["case", [">", ["get", "stopped"], 0], colors.stopped, colors.working],
      "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
      "circle-stroke-width": 3,
      "circle-stroke-color": colors.outline,
    },
  });
  map.addLayer({
    id: "lift-cluster-count",
    type: "symbol",
    source: SOURCE,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": LABEL_FONT,
      "text-size": 13,
      "text-allow-overlap": true,
    },
    paint: { "text-color": colors.outline },
  });
  map.addLayer({
    id: "lift-pins",
    type: "symbol",
    source: SOURCE,
    filter: ["!", ["has", "point_count"]],
    layout: {
      "icon-image": ["concat", "lift-pin-", ["get", "state"]],
      "icon-size": iconSize(props.selectedId),
      "icon-allow-overlap": true,
      "symbol-sort-key": ["case", ["==", ["get", "state"], "stopped"], 2, 1],
    },
  });
  map.addSource(YOU_SOURCE, { type: "geojson", data: youData(props.you) });
  map.addLayer({
    id: "lift-you",
    type: "circle",
    source: YOU_SOURCE,
    paint: {
      "circle-color": colors.you,
      "circle-radius": 7,
      "circle-stroke-width": 3,
      "circle-stroke-color": colors.outline,
    },
  });
}

function useStyleUrl(styles: MapViewProps["styles"]): string {
  const { resolvedTheme } = useTheme();
  const locale = useLocale();
  const url = resolvedTheme === "dark" ? styles.dark : styles.light;
  return url.startsWith(OWN_STYLE) ? `${url}?lang=${encodeURIComponent(locale)}` : url;
}

function useControlLocale(): Record<string, string> {
  const t = useTranslations("ui.map");
  return {
    "NavigationControl.ZoomIn": t("zoomIn"),
    "NavigationControl.ZoomOut": t("zoomOut"),
  };
}

function MapFrame({
  label,
  height,
  className,
  state,
  children,
}: {
  label: string;
  height: number;
  className?: string | undefined;
  state: LoadState;
  children: ReactNode;
}) {
  const t = useTranslations("ui.map");
  return (
    <div
      role="region"
      aria-label={label}
      aria-busy={state === "loading"}
      data-map-state={state}
      className={cn(
        "relative w-full overflow-hidden rounded-md border border-border bg-surface-muted",
        className,
      )}
      style={{ height }}
    >
      {children}
      {state === "loading" ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 animate-pulse bg-surface-muted"
        />
      ) : null}
      {state === "failed" ? (
        <p
          role="status"
          className="shadow-sm absolute inset-x-3 top-3 rounded-md border border-border bg-surface-raised px-3 py-2 text-secondary text-text-muted"
        >
          {t("loadFailed")}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Swaps the style when the theme changes, after the map was created with the
 * first one. Not diffed: a diff against our added layers would drop them
 * without firing style.load again.
 */
function useStyleSwitch(mapRef: { readonly current: MapLibreMap | null }, styleUrl: string): void {
  const applied = useRef(styleUrl);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || applied.current === styleUrl) return;
    applied.current = styleUrl;
    map.setStyle(styleUrl, { diff: false });
  }, [mapRef, styleUrl]);
}

/** Creates a MapLibre map on the element and reports when it is drawn or failed. */
function createMap(
  element: HTMLElement,
  style: string,
  locale: Record<string, string>,
  onState: (state: LoadState) => void,
  view: { center: [number, number]; zoom: number; bounds?: [[number, number], [number, number]] },
): MapLibreMap {
  const map = new MapLibreMap({
    container: element,
    style,
    center: view.center,
    zoom: view.zoom,
    attributionControl: { compact: true },
    locale,
    ...(view.bounds ? { bounds: view.bounds, fitBoundsOptions: { padding: 48, maxZoom: 15 } } : {}),
  });
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  map.on("load", () => onState("ready"));
  // Before the first draw, an error means the style or tiles can't be fetched.
  map.on("error", () => {
    if (!map.loaded()) onState("failed");
  });
  return map;
}

export function MapViewImpl(props: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const latest = useRef(props);
  const styleUrl = useStyleUrl(props.styles);
  const locale = useControlLocale();
  const [state, setState] = useState<LoadState>("loading");

  useEffect(() => {
    latest.current = props;
  });

  // Create the map once; later prop changes update it in place.
  useEffect(() => {
    if (!container.current) return;
    const bounds = boundsOf(latest.current.pins);
    const map = createMap(container.current, styleUrl, locale, setState, {
      center: [DEFAULT_CENTER.lon, DEFAULT_CENTER.lat],
      zoom: DEFAULT_ZOOM,
      ...(bounds ? { bounds } : {}),
    });
    mapRef.current = map;
    map.on("style.load", () => addPinLayers(map, latest.current, palette()));
    map.on("click", "lift-clusters", (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      const clusterId = feature?.properties?.cluster_id as number | undefined;
      if (clusterId === undefined || feature?.geometry.type !== "Point") return;
      const [lon, lat] = (feature.geometry as { coordinates: [number, number] }).coordinates;
      void map
        .getSource<GeoJSONSource>(SOURCE)
        ?.getClusterExpansionZoom(clusterId)
        .then((zoom) => map.easeTo({ center: [lon, lat], zoom }));
    });
    map.on("click", "lift-pins", (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id) latest.current.onSelect?.(id);
    });
    for (const layer of ["lift-clusters", "lift-pins"]) {
      map.on("mouseenter", layer, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
      });
    }
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // Created once per mount; style, pins and selection have their own effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Light and dark: a full style reload (no diff) fires style.load, which adds our layers back.
  useStyleSwitch(mapRef, styleUrl);

  useEffect(() => {
    mapRef.current
      ?.getSource<GeoJSONSource>(SOURCE)
      ?.setData(pinsToGeoJson(props.pins) as GeoJsonData);
  }, [props.pins]);

  useEffect(() => {
    const map = mapRef.current;
    map?.getSource<GeoJSONSource>(YOU_SOURCE)?.setData(youData(props.you));
    if (map && props.you && latest.current.followYou) {
      map.easeTo({ center: [props.you.lon, props.you.lat], zoom: Math.max(map.getZoom(), 15) });
    }
  }, [props.you]);

  // A new fit key (a locality picked) zooms to the pins shown now; the first render keeps the start view.
  const fitted = useRef(props.fitKey);
  useEffect(() => {
    if (fitted.current === props.fitKey) return;
    fitted.current = props.fitKey;
    const bounds = boundsOf(latest.current.pins);
    if (bounds) mapRef.current?.fitBounds(bounds, { padding: 48, maxZoom: 15 });
  }, [props.fitKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("lift-pins")) return;
    map.setLayoutProperty("lift-pins", "icon-size", iconSize(props.selectedId));
    // Only a new selection moves the view; a re-render with new pin arrays doesn't.
    const pin = latest.current.pins.find((p) => p.id === props.selectedId);
    if (pin) map.easeTo({ center: [pin.lon, pin.lat], zoom: Math.max(map.getZoom(), 15) });
  }, [props.selectedId]);

  return (
    <MapFrame
      label={props.label}
      height={props.height ?? 480}
      className={props.className}
      state={state}
    >
      <div ref={container} className="size-full" data-testid="map-canvas" />
    </MapFrame>
  );
}

export function LocationPickerImpl(props: LocationPickerProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const latest = useRef(props);
  const styleUrl = useStyleUrl(props.styles);
  const locale = useControlLocale();
  const [state, setState] = useState<LoadState>("loading");

  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    if (!container.current) return;
    const start = latest.current.value ?? DEFAULT_CENTER;
    const map = createMap(container.current, styleUrl, locale, setState, {
      center: [start.lon, start.lat],
      zoom: latest.current.value ? 16 : DEFAULT_ZOOM,
    });
    mapRef.current = map;
    const place = (lat: number, lon: number) => {
      if (markerRef.current) {
        markerRef.current.setLngLat([lon, lat]);
        return;
      }
      const marker = new Marker({ draggable: true, color: palette().working });
      marker.on("dragend", () => {
        const at = marker.getLngLat();
        latest.current.onChange({ lat: at.lat, lon: at.lng });
      });
      markerRef.current = marker.setLngLat([lon, lat]).addTo(map);
    };
    if (latest.current.value) place(latest.current.value.lat, latest.current.value.lon);
    map.on("click", (e) => {
      place(e.lngLat.lat, e.lngLat.lng);
      latest.current.onChange({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });
    return () => {
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // Created once per mount; style and value have their own effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useStyleSwitch(mapRef, styleUrl);

  // A value typed into the form fields moves the marker too.
  useEffect(() => {
    const v = props.value;
    const marker = markerRef.current;
    if (!v || !marker) return;
    const at = marker.getLngLat();
    if (Math.abs(at.lat - v.lat) > 1e-7 || Math.abs(at.lng - v.lon) > 1e-7) {
      marker.setLngLat([v.lon, v.lat]);
      mapRef.current?.easeTo({ center: [v.lon, v.lat] });
    }
  }, [props.value]);

  return (
    <MapFrame
      label={props.label}
      height={props.height ?? 320}
      className={props.className}
      state={state}
    >
      <div ref={container} className="size-full" data-testid="map-canvas" />
    </MapFrame>
  );
}
