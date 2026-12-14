import { describe, expect, it } from "vitest";

import { addressMoved, coordinate, distanceM, insideMoldova } from "./location";

describe("insideMoldova", () => {
  it("accepts Chișinău, Bălți and Cahul and refuses Bucharest, Kyiv and swapped coordinates", () => {
    expect(insideMoldova(47.0105, 28.8638)).toBe(true);
    expect(insideMoldova(47.7617, 27.9289)).toBe(true);
    expect(insideMoldova(45.9075, 28.1944)).toBe(true);
    expect(insideMoldova(44.4268, 26.1025)).toBe(false);
    expect(insideMoldova(50.4501, 30.5234)).toBe(false);
    expect(insideMoldova(28.8638, 47.0105)).toBe(false);
  });
});

describe("distanceM", () => {
  it("is zero for the same point and about 111 km per degree of latitude", () => {
    const p = { lat: 47, lon: 28.8 };
    expect(distanceM(p, p)).toBe(0);
    expect(distanceM(p, { lat: 48, lon: 28.8 })).toBeCloseTo(111_195, -2);
  });

  it("measures a short distance inside a city to the metre", () => {
    const a = { lat: 47.0245, lon: 28.8322 };
    const b = { lat: 47.0262, lon: 28.8355 };
    // 189 m north and 250 m east: about 313.5 m.
    expect(Math.round(distanceM(a, b))).toBe(314);
  });
});

describe("coordinate", () => {
  it("keeps six decimals", () => {
    expect(coordinate(47.01234567)).toBe("47.012346");
    expect(coordinate(28.8)).toBe("28.800000");
  });
});

describe("addressMoved", () => {
  const home = { addressLine: "str. Ismail 12", locality: "Chișinău", district: null };

  it("ignores spacing and case", () => {
    expect(addressMoved(home, { addressLine: " STR. ISMAIL 12 ", locality: "chișinău" })).toBe(
      false,
    );
  });

  it("sees a new street, locality or district", () => {
    expect(addressMoved(home, { ...home, addressLine: "str. Ismail 14" })).toBe(true);
    expect(addressMoved(home, { ...home, locality: "Bălți" })).toBe(true);
    expect(addressMoved(home, { ...home, district: "Centru" })).toBe(true);
  });
});
