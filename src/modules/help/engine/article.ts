import type { PermissionCode } from "@/platform/actor";

import type { HelpGuide, HelpGuideView } from "./guide";

/**
 * The help article format (ADR-100). Every window is explained the same way,
 * so the shape is fixed here and the build checks it: what the window is for,
 * who sees it, the screen part by part, step-by-step scenarios, statuses,
 * common mistakes and related windows. Text is plain (no Markdown); the
 * article file holds ro, ru and en.
 */
export const HELP_LOCALES = ["ro", "ru", "en"] as const;
export type HelpLocale = (typeof HELP_LOCALES)[number];

/** Left-menu sections, for the help centre's table of contents. */
export const HELP_SECTIONS = [
  "overview",
  "register",
  "servicing",
  "finance",
  "sales",
  "projects",
  "administration",
  "field",
] as const;
export type HelpSection = (typeof HELP_SECTIONS)[number];

export interface HelpScreenPart {
  /** The button, filter, column or field, as the screen names it. */
  label: string;
  text: string;
}

export interface HelpHowTo {
  title: string;
  steps: readonly string[];
  note?: string;
}

export interface HelpStatus {
  label: string;
  text: string;
}

export interface HelpMistake {
  problem: string;
  fix: string;
}

export interface HelpArticleText {
  title: string;
  /** Two or three sentences: what the window is for. */
  purpose: string;
  /** Who sees it and who may change what, in plain words. */
  access: readonly string[];
  /** The screen, part by part (numbered; the numbers match the screenshot markers). */
  screen: readonly HelpScreenPart[];
  howTo: readonly HelpHowTo[];
  statuses?: readonly HelpStatus[];
  mistakes?: readonly HelpMistake[];
  /** One caption per screenshot of the article, in the same order (also the picture's alt text). */
  captions?: readonly string[];
}

export interface HelpArticle {
  /** Stable id, also the URL: /help/<id>. */
  id: string;
  section: HelpSection;
  /** Page routes it explains, as folder paths without the locale: "/register/elevators/[id]". */
  routes: readonly string[];
  /** The reader needs one of these to see the article (the page's own permission). Empty: any staff. */
  permissions: readonly PermissionCode[];
  /** Ids of related articles. */
  related?: readonly string[];
  /**
   * Screenshot ids, taken by `pnpm help:screens` (tests/help-screens/shots.ts)
   * into public/help/<article id>/. Their marker numbers are the screen parts'.
   */
  screenshots?: readonly string[];
  /** How-tos the CRM can play on the real window with a cursor (ADR-105). */
  guides?: readonly HelpGuide[];
  text: Record<HelpLocale, HelpArticleText>;
}

export const HELP_DEVICES = ["desktop", "phone"] as const;
export type HelpDevice = (typeof HELP_DEVICES)[number];

/** A numbered box on a screenshot, in fractions (0 to 1) of its width and height. */
export interface HelpMarker {
  n: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One taken picture, as recorded by `pnpm help:screens`. */
export interface HelpShot {
  width: number;
  height: number;
  markers: readonly HelpMarker[];
}

/** src/modules/help/screens/<article id>.json: shot id, then locale, then device. */
export type HelpScreenFile = Record<
  string,
  Partial<Record<HelpLocale, Partial<Record<HelpDevice, HelpShot>>>>
>;

/** The picture file of one shot, under public/. */
export function shotPath(
  articleId: string,
  shotId: string,
  locale: HelpLocale,
  device: HelpDevice,
): string {
  return `/help/${articleId}/${shotId}.${locale}.${device}.jpg`;
}

/** A screenshot as one reader sees it: their language, each device that has a picture. */
export interface HelpScreenshotView {
  id: string;
  caption: string;
  pictures: readonly ({ device: HelpDevice; src: string } & HelpShot)[];
}

/** The article as one reader sees it: one language, related titles resolved. */
export interface HelpArticleView {
  id: string;
  section: HelpSection;
  text: HelpArticleText;
  related: readonly { id: string; title: string }[];
  screenshots: readonly HelpScreenshotView[];
  /** On-screen guides the reader has every permission for. */
  guides: readonly HelpGuideView[];
}

export function isHelpLocale(value: string): value is HelpLocale {
  return (HELP_LOCALES as readonly string[]).includes(value);
}
