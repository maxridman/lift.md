/**
 * Nominatim (OpenStreetMap) address lookup for the register's `Geocoder` port
 * (structural; elevator map phase 3, ADR-071). One GET per address with Node
 * fetch, no SDK. The public server allows one request a second and asks every
 * client to identify itself; the worker's job paces the calls, this adapter
 * only sends them. Max agreed on 2026-12-14 that building addresses may go to
 * Nominatim; nothing else about the client is sent.
 */
export interface NominatimOptions {
  /** https://nominatim.openstreetmap.org or a self-hosted server. */
  baseUrl: string;
  /** Identifies this application, as the usage policy asks. */
  userAgent: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** Structural copies of the register port (integrations import no module). */
type GeocodePrecision = "house" | "street" | "locality";
interface GeocodeQuery {
  addressLine: string;
  locality: string;
  district: string | null;
}
interface GeocodeHit {
  lat: number;
  lon: number;
  precision: GeocodePrecision;
}

export class NominatimError extends Error {
  constructor(readonly status: number) {
    super(`Nominatim answered ${status}`);
  }
}

/**
 * Nominatim's place_rank: 30 a house or building, 26-27 a street, 16-25 a
 * town, village or quarter. Anything coarser (a district or the country) is
 * no use for a pin.
 */
export function precisionOf(placeRank: number): GeocodePrecision | null {
  if (placeRank >= 28) return "house";
  if (placeRank >= 26) return "street";
  if (placeRank >= 16) return "locality";
  return null;
}

export function queryText(query: GeocodeQuery): string {
  return [query.addressLine, query.district, query.locality, "Moldova"]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
}

export function createNominatimGeocoder(options: NominatimOptions) {
  const base = options.baseUrl.replace(/\/$/, "");
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;

  return {
    async geocode(query: GeocodeQuery): Promise<GeocodeHit | null> {
      const url = new URL(`${base}/search`);
      url.searchParams.set("q", queryText(query));
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("countrycodes", "md");
      url.searchParams.set("limit", "1");
      url.searchParams.set("accept-language", "ro");
      const response = await doFetch(url, {
        headers: { "User-Agent": options.userAgent, Accept: "application/json" },
        // The configured server answers itself; a redirect elsewhere is refused.
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new NominatimError(response.status);
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new NominatimError(502);
      }
      if (!Array.isArray(body)) throw new NominatimError(502);
      const first = body[0] as { lat?: unknown; lon?: unknown; place_rank?: unknown } | undefined;
      if (!first) return null;
      const lat = Number(first.lat);
      const lon = Number(first.lon);
      const precision = precisionOf(Number(first.place_rank));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !precision) return null;
      return { lat, lon, precision };
    },
  };
}
