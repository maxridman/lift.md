import { mkdirSync, writeFileSync } from "node:fs";

import { chromium } from "@playwright/test";

/**
 * Renders the home-screen icons (ADR-066) from the temporary mark in
 * src/app/icon.svg (ADR-031, Lift Blue ADR-050) into public/icons. Run again
 * when the mark changes: `pnpm exec tsx scripts/app-icons.ts`.
 */
const BLUE = "#1F4FB8";
const MARK = `<path d="M11 8v13.5h10" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;

/** `any` icons keep the rounded tile; maskable ones fill the square and keep the mark in the safe zone. */
function svg(kind: "any" | "maskable"): string {
  if (kind === "any") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${BLUE}"/>${MARK}</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${BLUE}"/><g transform="translate(3.2 3.2) scale(0.8)">${MARK}</g></svg>`;
}

const ICONS = [
  { file: "icon-192.png", size: 192, kind: "any" },
  { file: "icon-512.png", size: 512, kind: "any" },
  { file: "maskable-512.png", size: 512, kind: "maskable" },
  // iOS draws its own rounded corners, so the touch icon fills the square.
  { file: "apple-touch-icon.png", size: 180, kind: "maskable" },
] as const;

async function main(): Promise<void> {
  mkdirSync("public/icons", { recursive: true });
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    for (const icon of ICONS) {
      const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } });
      await page.setContent(
        `<html><body style="margin:0;background:transparent">${svg(icon.kind).replace(
          "<svg ",
          `<svg width="${icon.size}" height="${icon.size}" `,
        )}</body></html>`,
      );
      writeFileSync(`public/icons/${icon.file}`, await page.screenshot({ omitBackground: true }));
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

void main();
