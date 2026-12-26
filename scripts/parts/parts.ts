/**
 * The part search test (ADR-108, plan criterion 5): part numbers printed on
 * real elevator parts, all found in public shops and makers' catalogues on
 * 2026-12-26. None comes from our own requests.
 */
export interface TestPart {
  number: string;
  make: string;
  name: string;
}

const of = (make: string, name: string, numbers: readonly string[]): TestPart[] =>
  numbers.map((number) => ({ number, make, name }));

export const REAL_PARTS: readonly TestPart[] = [
  ...of("Otis", "Electronic board", ["GBA26800LB1", "GAA26800AR2", "GCA26800J1"]),
  ...of("Otis", "Elevator spare part", ["AAA21305BN", "AAA21290R", "DAA26200BW", "DAA26204BB"]),
  ...of("KONE", "Electronic board", ["KM713140G01", "KM713100G01", "KM713930G01"]),
  ...of("KONE", "Elevator spare part", ["KM601428H01", "BEE400924008"]),
  ...of("Schindler", "Electronic board", [
    "594126",
    "591840",
    "591724",
    "591728",
    "590873",
    "57618274",
  ]),
  ...of("Monarch", "Elevator board", [
    "MCTC-MCB-B",
    "MCTC-MCB-C2",
    "MCTC-CCB-A",
    "MCTC-HCB-H",
    "MCTC-HCB-R1",
  ]),
  ...of("Mitsubishi", "Elevator board", ["KCD-701C", "KCA-1001C", "P203783B000G01"]),
  ...of("ThyssenKrupp", "Elevator board", ["6300ACY1", "105251"]),
  ...of("Wittur", "Door spare part", ["2C2A390080"]),
  ...of("Heidenhain", "Encoder ERN 1387", ["385438-87"]),
];

/** Made up: one sign away from a real one. Nothing may be shown as this exact number. */
export const INVENTED_PARTS: readonly TestPart[] = [
  ...of("KONE", "Electronic board", ["KM713140G97"]),
  ...of("Otis", "Electronic board", ["GBA26800ZZ91"]),
  ...of("Monarch", "Elevator board", ["MCTC-MCB-Q77"]),
];

/** Criterion 5: how many real numbers need at least one exact offer. */
export const ENOUGH = 20;
