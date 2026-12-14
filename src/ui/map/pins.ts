import type { LatLon, MapPin, MapPinState } from "./types";

/** Chișinău centre: the view when there is nothing to show yet. */
export const DEFAULT_CENTER: LatLon = { lat: 47.0105, lon: 28.8638 };
export const DEFAULT_ZOOM = 11;

export const PIN_STATES: readonly MapPinState[] = ["working", "stopped", "unchecked"];

export interface PinFeatureCollection {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    id?: undefined;
    geometry: { type: "Point"; coordinates: [number, number] };
    properties: { id: string; state: MapPinState; label: string; stopped: 0 | 1 };
  }[];
}

/** GeoJSON for the map source; `stopped` lets a cluster turn red when any pin in it is stopped. */
export function pinsToGeoJson(pins: readonly MapPin[]): PinFeatureCollection {
  return {
    type: "FeatureCollection",
    features: pins.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: {
        id: p.id,
        state: p.state,
        label: p.label,
        stopped: p.state === "stopped" ? 1 : 0,
      },
    })),
  };
}

/** [[west, south], [east, north]] of the pins, or null when there are none. */
export function boundsOf(points: readonly LatLon[]): [[number, number], [number, number]] | null {
  if (points.length === 0) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const p of points) {
    west = Math.min(west, p.lon);
    east = Math.max(east, p.lon);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  return [
    [west, south],
    [east, north],
  ];
}
