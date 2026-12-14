/** Structural copies of the register port (integrations import no module). */
interface GeocodeQuery {
  addressLine: string;
  locality: string;
  district: string | null;
}
interface GeocodeHit {
  lat: number;
  lon: number;
  precision: "house" | "street" | "locality";
}

/**
 * In-memory address lookup for tests and the demo (every port has a fake).
 * Known addresses answer from `places` (keyed "address, locality"); any other
 * address in a known locality lands near its centre as precision "locality";
 * the rest is not found. `fail(true)` makes calls throw like a server that
 * can't be reached.
 */
export function createFakeGeocoder(
  places: Record<string, GeocodeHit> = {},
  localities: Record<string, { lat: number; lon: number }> = {
    chișinău: { lat: 47.0105, lon: 28.8638 },
    bălți: { lat: 47.7617, lon: 27.9289 },
  },
) {
  const calls: GeocodeQuery[] = [];
  let failing = false;
  return {
    calls,
    fail: (on: boolean) => {
      failing = on;
    },
    async geocode(query: GeocodeQuery): Promise<GeocodeHit | null> {
      calls.push(query);
      if (failing) throw new Error("fake geocoder down");
      const known = places[`${query.addressLine}, ${query.locality}`];
      if (known) return known;
      const centre = localities[query.locality.trim().toLocaleLowerCase("ro")];
      return centre ? { ...centre, precision: "locality" } : null;
    },
  };
}
