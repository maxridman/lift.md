import { describe, expect, it } from "vitest";

import { googleMapsLink } from "./map-link";

describe("googleMapsLink", () => {
  it("points Google Maps at the pin with six decimals", () => {
    expect(googleMapsLink(47.0105, 28.8638)).toBe(
      "https://www.google.com/maps/search/?api=1&query=47.010500,28.863800",
    );
  });

  it("keeps negative coordinates", () => {
    expect(googleMapsLink(-33.8688, 151.2093123456)).toBe(
      "https://www.google.com/maps/search/?api=1&query=-33.868800,151.209312",
    );
  });

  it("refuses coordinates outside the globe", () => {
    expect(() => googleMapsLink(91, 0)).toThrow(RangeError);
    expect(() => googleMapsLink(0, Number.NaN)).toThrow(RangeError);
  });
});
