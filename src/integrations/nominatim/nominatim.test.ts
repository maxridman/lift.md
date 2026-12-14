import { describe, expect, it } from "vitest";

import { createNominatimGeocoder, NominatimError, precisionOf, queryText } from "./nominatim";

/** A trimmed jsonv2 answer, shaped like Nominatim's /search. */
const HOUSE = [
  {
    place_id: 1,
    lat: "47.0245112",
    lon: "28.8323419",
    category: "building",
    type: "apartments",
    place_rank: 30,
    addresstype: "building",
  },
];

function recorder(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const doFetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, doFetch };
}

const query = { addressLine: "str. Ismail 12", locality: "Chișinău", district: null };

describe("Nominatim adapter", () => {
  it("asks for one Moldovan result with the app's user agent and reads the point", async () => {
    const { calls, doFetch } = recorder(200, HOUSE);
    const geocoder = createNominatimGeocoder({
      baseUrl: "https://nominatim.example/",
      userAgent: "lift-crm/1.0 (+https://crm.example)",
      fetch: doFetch,
    });
    expect(await geocoder.geocode(query)).toEqual({
      lat: 47.0245112,
      lon: 28.8323419,
      precision: "house",
    });
    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe("https://nominatim.example/search");
    expect(url.searchParams.get("q")).toBe("str. Ismail 12, Chișinău, Moldova");
    expect(url.searchParams.get("countrycodes")).toBe("md");
    expect(url.searchParams.get("limit")).toBe("1");
    expect(new Headers(calls[0]!.init.headers).get("user-agent")).toBe(
      "lift-crm/1.0 (+https://crm.example)",
    );
  });

  it("answers null for no result or a place too coarse for a pin", async () => {
    const empty = recorder(200, []);
    const g1 = createNominatimGeocoder({
      baseUrl: "https://n",
      userAgent: "t",
      fetch: empty.doFetch,
    });
    expect(await g1.geocode(query)).toBeNull();
    const region = recorder(200, [{ lat: "47", lon: "28.5", place_rank: 12 }]);
    const g2 = createNominatimGeocoder({
      baseUrl: "https://n",
      userAgent: "t",
      fetch: region.doFetch,
    });
    expect(await g2.geocode(query)).toBeNull();
  });

  it("throws on an error status or a body that isn't a list, for the job to retry", async () => {
    const busy = recorder(429, { error: "slow down" });
    const g1 = createNominatimGeocoder({
      baseUrl: "https://n",
      userAgent: "t",
      fetch: busy.doFetch,
    });
    await expect(g1.geocode(query)).rejects.toBeInstanceOf(NominatimError);
    const odd = recorder(200, "<html>");
    const g2 = createNominatimGeocoder({
      baseUrl: "https://n",
      userAgent: "t",
      fetch: odd.doFetch,
    });
    await expect(g2.geocode(query)).rejects.toMatchObject({ status: 502 });
  });

  it("maps place ranks to precision and builds the query from the parts it has", () => {
    expect([30, 28, 27, 26, 20, 16, 15].map(precisionOf)).toEqual([
      "house",
      "house",
      "street",
      "street",
      "locality",
      "locality",
      null,
    ]);
    expect(
      queryText({ addressLine: " bd. Dacia 20 ", locality: "Chișinău", district: "Botanica" }),
    ).toBe("bd. Dacia 20, Botanica, Chișinău, Moldova");
  });
});
