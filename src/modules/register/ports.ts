import type { ActorContext } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";

/**
 * Ports the register needs from modules that depend on it (it may not import
 * them). Composition wires the implementations (docs/ARCHITECTURE.md 4.3).
 */
export interface PeriodLock {
  /**
   * True when the billing month containing `day`, or any later month, is
   * closed (ADR-025): a change from `day` runs forward. Call it inside the
   * transaction that makes the change; the answer holds until it ends.
   */
  isLockedFrom(tx: Tx, day: string): Promise<boolean>;
}

/**
 * What billing already holds for a contract from a month on (ADR-113): a
 * change of how often it is billed must not touch a month that was billed,
 * nor silently move work entered by hand to another statement. Months are
 * "YYYY-MM". Call it after `PeriodLock`, inside the same transaction.
 */
export interface ContractActs {
  from(tx: Tx, contractId: string, day: string): Promise<{ approved: string[]; byHand: string[] }>;
}

/** A company in the state register, as the client form shows it. */
export interface RegisterCompany {
  idno: string | null;
  name: string;
  legalForm: string | null;
  address: string | null;
  /** active, in_liquidation, insolvent, liquidated or removed (derived from the register). */
  status: string;
  registeredOn: string | null;
  liquidatedOn: string | null;
}

/** One company with its current leaders, founders and activities. */
export interface RegisterCompanyDetail extends RegisterCompany {
  snapshotDate: string | null;
  roles: { kind: string; personName: string; roleText: string | null; shareBp: number | null }[];
  activities: { code: string; licensed: boolean; name: string | null }[];
}

/** A status, leader or founder change of a company in a recent snapshot. */
export interface RegisterCompanyChange {
  idno: string;
  companyName: string;
  status: string;
  kind: "status" | "removed" | "leaders" | "founders";
  oldValue: string | null;
  newValue: string | null;
  snapshotDate: string | null;
}

/**
 * The state register (companydir, ADR-062) as the register sees it: it never
 * reads companydir tables. Each call authorizes `companydir.read` itself.
 * Composition wires `@/modules/companydir`; tests use the in-memory fake.
 */
export interface CompanyLookup {
  /** By name or IDNO; `limit` defaults to 10 (autocomplete) and is clamped to 20. */
  search(db: Db, ctx: ActorContext, q: string, limit?: number): Promise<RegisterCompany[]>;
  byIdno(db: Db, ctx: ActorContext, idno: string): Promise<RegisterCompanyDetail | null>;
  changesForIdnos(
    db: Db,
    ctx: ActorContext,
    idnos: readonly string[],
  ): Promise<RegisterCompanyChange[]>;
}

/** How exactly an address lookup placed a building (ADR-071). */
export type GeocodePrecision = "house" | "street" | "locality";

export interface GeocodeQuery {
  addressLine: string;
  locality: string;
  district: string | null;
}

export interface GeocodeHit {
  lat: number;
  lon: number;
  precision: GeocodePrecision;
}

/**
 * Turns a building's address into a point (ADR-071). Runs only in the worker,
 * one request a second (the public Nominatim policy). Null when the address
 * isn't found; throws when the service can't be reached.
 */
export interface Geocoder {
  geocode(query: GeocodeQuery): Promise<GeocodeHit | null>;
}

/**
 * The self-hosted map file (ADR-071 phase 6): one `.pmtiles` archive in the
 * bucket, read in byte ranges. Composition wires it from MAP_TILES_KEY.
 */
export interface MapTileStore {
  /** Bytes `start` to `end` (inclusive); null when the file is missing or the range is past its end. */
  readRange(
    start: number,
    end: number,
  ): Promise<{ bytes: Uint8Array; totalBytes: number; etag: string | null } | null>;
}
