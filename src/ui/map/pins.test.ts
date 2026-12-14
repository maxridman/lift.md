import { describe, expect, it } from "vitest";

import { boundsOf, pinsToGeoJson } from "./pins";

describe("pinsToGeoJson", () => {
  it("puts longitude first and flags stopped pins for cluster colouring", () => {
    const fc = pinsToGeoJson([
      { id: "a", lat: 47.01, lon: 28.86, state: "stopped", label: "str. Ismail 88" },
      { id: "b", lat: 47.02, lon: 28.87, state: "unchecked", label: "bd. Dacia 2" },
    ]);
    expect(fc.features[0]!.geometry.coordinates).toEqual([28.86, 47.01]);
    expect(fc.features[0]!.properties).toEqual({
      id: "a",
      state: "stopped",
      label: "str. Ismail 88",
      stopped: 1,
    });
    expect(fc.features[1]!.properties.stopped).toBe(0);
  });
});

describe("boundsOf", () => {
  it("answers null for no points", () => {
    expect(boundsOf([])).toBeNull();
  });

  it("spans all points as [[west, south], [east, north]]", () => {
    expect(
      boundsOf([
        { lat: 47.0, lon: 28.9 },
        { lat: 46.8, lon: 29.1 },
        { lat: 47.2, lon: 28.7 },
      ]),
    ).toEqual([
      [28.7, 46.8],
      [29.1, 47.2],
    ]);
  });
});
