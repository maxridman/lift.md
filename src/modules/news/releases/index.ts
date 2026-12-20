import type { Release } from "../engine/news";
import { next } from "./next";

/** Every CRM version note (ADR-100), newest last; the feed sorts them by date. */
export const RELEASES: readonly Release[] = [next];
