import type { Release } from "../engine/news";
import { v20261220_1 } from "./2026-12-20-1";
import { v20261220_2 } from "./2026-12-20-2";
import { v20261220_3 } from "./2026-12-20-3";
import { v20261220_4 } from "./2026-12-20-4";
import { v20261220_5 } from "./2026-12-20-5";
import { v20261220_6 } from "./2026-12-20-6";
import { v20261220_7 } from "./2026-12-20-7";
import { v20261220_8 } from "./2026-12-20-8";
import { v20261220_9 } from "./2026-12-20-9";
import { v20261220_10 } from "./2026-12-20-10";
import { v20261222_1 } from "./2026-12-22-1";
import { v20261224_1 } from "./2026-12-24-1";
import { v20261224_2 } from "./2026-12-24-2";
import { v20261225_1 } from "./2026-12-25-1";
import { v20261225_2 } from "./2026-12-25-2";
import { v20261225_3 } from "./2026-12-25-3";
import { v20261225_4 } from "./2026-12-25-4";
import { v20261225_5 } from "./2026-12-25-5";
import { v20261225_6 } from "./2026-12-25-6";
import { v20261225_7 } from "./2026-12-25-7";
import { v20261226_1 } from "./2026-12-26-1";
import { v20261226_2 } from "./2026-12-26-2";
import { v20261226_3 } from "./2026-12-26-3";
import { v20261226_4 } from "./2026-12-26-4";
import { v20261226_5 } from "./2026-12-26-5";
import { v20261226_6 } from "./2026-12-26-6";
import { v20261227_1 } from "./2026-12-27-1";
import { v20261227_2 } from "./2026-12-27-2";
import { v20261227_3 } from "./2026-12-27-3";
import { v20261227_4 } from "./2026-12-27-4";
import { v20261227_5 } from "./2026-12-27-5";
import { v20261228_1 } from "./2026-12-28-1";
import { v20261229_1 } from "./2026-12-29-1";
import { v20261229_2 } from "./2026-12-29-2";
import { v20261229_3 } from "./2026-12-29-3";
import { v20261229_4 } from "./2026-12-29-4";
import { v20261229_5 } from "./2026-12-29-5";
import { v20261229_6 } from "./2026-12-29-6";
import { v20261229_7 } from "./2026-12-29-7";
import { v20261229_8 } from "./2026-12-29-8";
import { v20261229_9 } from "./2026-12-29-9";
import { v20261229_10 } from "./2026-12-29-10";
import { v20261229_11 } from "./2026-12-29-11";
import { v20261229_12 } from "./2026-12-29-12";
import { v20261229_13 } from "./2026-12-29-13";
import { v20261229_14 } from "./2026-12-29-14";
import { v20261229_15 } from "./2026-12-29-15";
import { v20261230_1 } from "./2026-12-30-1";

/**
 * Every CRM update's notes (ADR-100), oldest first: one news item per update,
 * so earlier updates stay in the feed. A PR that changes what users see adds
 * a new file `YYYY-MM-DD-N.ts` (version `YYYY.MM.DD.N`, N counting that day's
 * updates from 1) with its lines in ro, ru and en, and lists it last here.
 */
export const RELEASES: readonly Release[] = [
  v20261220_1,
  v20261220_2,
  v20261220_3,
  v20261220_4,
  v20261220_5,
  v20261220_6,
  v20261220_7,
  v20261220_8,
  v20261220_9,
  v20261220_10,
  v20261222_1,
  v20261224_1,
  v20261224_2,
  v20261225_1,
  v20261225_2,
  v20261225_3,
  v20261225_4,
  v20261225_5,
  v20261225_6,
  v20261225_7,
  v20261226_1,
  v20261226_2,
  v20261226_3,
  v20261226_4,
  v20261226_5,
  v20261226_6,
  v20261227_1,
  v20261227_2,
  v20261227_3,
  v20261227_4,
  v20261227_5,
  v20261228_1,
  v20261229_1,
  v20261229_2,
  v20261229_3,
  v20261229_4,
  v20261229_5,
  v20261229_6,
  v20261229_7,
  v20261229_8,
  v20261229_9,
  v20261229_10,
  v20261229_11,
  v20261229_12,
  v20261229_13,
  v20261229_14,
  v20261229_15,
  v20261230_1,
];
