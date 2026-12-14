import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import type { MapPin } from "./types";

/**
 * jsdom has no WebGL, so MapLibre is replaced by a small fake that records
 * the layers and lets the test fire the map's events.
 */
type Handler = (event?: unknown) => void;
const maps: FakeMap[] = [];

class FakeMap {
  handlers: { event: string; layer?: string; fn: Handler }[] = [];
  sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
  layers = new Set<string>();
  isLoaded = false;
  options: Record<string, unknown>;
  constructor(options: Record<string, unknown>) {
    this.options = options;
    maps.push(this);
  }
  on(event: string, a: string | Handler, b?: Handler) {
    if (typeof a === "string") this.handlers.push({ event, layer: a, fn: b! });
    else this.handlers.push({ event, fn: a });
    return this;
  }
  fire(event: string, layer?: string, payload?: unknown) {
    for (const h of this.handlers) if (h.event === event && h.layer === layer) h.fn(payload);
  }
  addControl() {}
  addSource(id: string) {
    this.sources.set(id, { setData: vi.fn() });
  }
  getSource(id: string) {
    return this.sources.get(id);
  }
  addLayer(layer: { id: string }) {
    this.layers.add(layer.id);
  }
  getLayer(id: string) {
    return this.layers.has(id) ? { id } : undefined;
  }
  setLayoutProperty() {}
  hasImage() {
    return false;
  }
  addImage() {}
  removeImage() {}
  loaded() {
    return this.isLoaded;
  }
  getCanvas() {
    return { style: {} as Record<string, string> };
  }
  getZoom() {
    return 11;
  }
  easeTo() {}
  setStyle() {}
  remove() {}
}

vi.mock("maplibre-gl", () => ({
  Map: FakeMap,
  Marker: class {},
  NavigationControl: class {},
  getVersion: () => "test",
  setWorkerUrl: vi.fn(),
  addProtocol: vi.fn(),
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

// Canvas drawing for the pin icons isn't available in jsdom.
HTMLCanvasElement.prototype.getContext = (() => ({
  beginPath() {},
  arc() {},
  fill() {},
  stroke() {},
  fillRect() {},
  fillText() {},
  getImageData: () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }),
})) as unknown as HTMLCanvasElement["getContext"];

const { MapViewImpl } = await import("./adapter");

const PINS: MapPin[] = [
  { id: "b1", lat: 47.02, lon: 28.83, state: "working", label: "str. Ion Creangă 49" },
  { id: "b2", lat: 47.0, lon: 28.86, state: "stopped", label: "bd. Dacia 24" },
];
const STYLES = {
  light: "https://tiles.example.test/light",
  dark: "https://tiles.example.test/dark",
};

beforeEach(() => {
  maps.length = 0;
});

describe("MapView", () => {
  it("is a labelled region that shows loading until the map is drawn", () => {
    renderWithIntl(<MapViewImpl pins={PINS} label="Lifts on the map" styles={STYLES} />);
    const region = screen.getByRole("region", { name: "Lifts on the map" });
    expect(region).toHaveAttribute("aria-busy", "true");
    const map = maps[0]!;
    expect(map.options.style).toBe(STYLES.light);
    expect(map.options.bounds).toEqual([
      [28.83, 47.0],
      [28.86, 47.02],
    ]);
    act(() => {
      map.fire("style.load");
      map.isLoaded = true;
      map.fire("load");
    });
    expect(region).toHaveAttribute("aria-busy", "false");
    expect(map.layers).toEqual(
      new Set(["lift-clusters", "lift-cluster-count", "lift-pins", "lift-you"]),
    );
  });

  it("says so when the background map can't be loaded", () => {
    renderWithIntl(<MapViewImpl pins={PINS} label="Lifts" styles={STYLES} />);
    act(() => maps[0]!.fire("error"));
    expect(screen.getByRole("status")).toHaveTextContent(/could not be loaded/);
  });

  it("reports the clicked pin and pushes new pins into the map", () => {
    const onSelect = vi.fn();
    const { rerender } = renderWithIntl(
      <MapViewImpl pins={PINS} label="Lifts" styles={STYLES} onSelect={onSelect} />,
    );
    const map = maps[0]!;
    act(() => map.fire("style.load"));
    act(() => map.fire("click", "lift-pins", { features: [{ properties: { id: "b2" } }] }));
    expect(onSelect).toHaveBeenCalledWith("b2");

    rerender(<MapViewImpl pins={PINS.slice(0, 1)} label="Lifts" styles={STYLES} />);
    const setData = map.getSource("lift-pins")!.setData;
    const last = setData.mock.calls.at(-1)![0] as { features: unknown[] };
    expect(last.features).toHaveLength(1);
  });
});
