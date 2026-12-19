/** The recorded MTender processes in tests/fixtures/mtender (plan step 1), contact points removed. */
import { readFileSync } from "node:fs";
import path from "node:path";

const DIR = path.resolve(import.meta.dirname, "../fixtures/mtender");

export const MATCHING = {
  /** Open for bids until 2026-12-23: Teleradio-Moldova, lift maintenance and modernisation, CPV 50750000-7. */
  openMaintenance: "ocds-b3wdp1-MD-1796914483022",
  /** CPV 50800000-3 (general repair); found only by its title "ascensoarelor". Award pending to ÎMS Liftservice. */
  titleOnly: "ocds-b3wdp1-MD-1764077698458",
  /** Russian title: "Услуга в области тестирования (испытание) лифта 2026". */
  russian: "ocds-b3wdp1-MD-1797250802245",
  smallMaintenance: "ocds-b3wdp1-MD-1797324887442",
  maintenance2027: "ocds-b3wdp1-MD-1796647291831",
  maintenanceTitle: "ocds-b3wdp1-MD-1796112940013",
  maintenance5000: "ocds-b3wdp1-MD-1796647633529",
} as const;

export const NOT_MATCHING = {
  /** A minibus with "электростеклоподъемники" (power windows). */
  carWindows: "ocds-b3wdp1-MD-1792144038450",
  /** Sanatorium services; "disponibilitatea ascensorului" only in a lot description. */
  sanatorium: "ocds-b3wdp1-MD-1794309173053",
  /** Fuel bought by ÎMS Liftservice: the lift company is the buyer. */
  fuelForLiftCompany: "ocds-b3wdp1-MD-1796047307363",
  /** Alarm buttons, one for the "liftier" (lift operator). */
  alarmButtons: "ocds-b3wdp1-MD-1795515379466",
  /** Electrical installation work, CPV 45310000-3 (not 45313). */
  electrical: "ocds-b3wdp1-MD-1797234929688",
} as const;

export function loadFixture(ocid: string): unknown {
  return JSON.parse(readFileSync(path.join(DIR, `${ocid}.json`), "utf8")) as unknown;
}
