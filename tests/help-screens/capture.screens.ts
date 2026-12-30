import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { type Browser, devices, test } from "@playwright/test";

import {
  HELP_DEVICES,
  HELP_LOCALES,
  type HelpDevice,
  type HelpLocale,
  type HelpMarker,
  type HelpScreenFile,
  shotPath,
} from "../../src/modules/help/engine/article";
import { freshFirstAdmin, setPasswordFromLink, signIn } from "../e2e/support/auth-db";
import { SHOTS, type ShotContext } from "./shots";

/**
 * `pnpm help:screens` (ADR-100): photographs the windows listed in shots.ts on
 * the demo data, in ro, ru and en, on a desktop and a phone, light theme.
 * Writes JPEGs to public/help/<article>/ and the marker boxes to
 * src/modules/help/screens/<article>.json. Run it against a LOCAL demo
 * database only (`pnpm db:seed`): it signs in as a fresh first admin, which
 * retires the database's other admins. `HELP_ARTICLES=stops,parts` takes only
 * those articles; `HELP_DEBUG=1` saves a picture of a failed step to the temp
 * folder. A missing marker is reported at the end and that article's
 * record is not written, so one broken shot doesn't lose the others. See
 * docs/TESTING.md.
 */
test.skip(!process.env.HELP_SCREENS, "only through pnpm help:screens");
test.setTimeout(45 * 60_000);

const ROOT = process.cwd();
/** A new address each run: the bootstrap refuses an email that already exists. */
const EMAIL = `help-screens-${Date.now()}@lift.local`;
const JPEG_QUALITY = 80;
const SIZES: Record<HelpDevice, { viewport: { width: number; height: number }; scale: number }> = {
  desktop: { viewport: { width: 1440, height: 900 }, scale: 1 },
  phone: { viewport: { width: 390, height: 844 }, scale: 2 },
};
/** Lets drawers and folds finish their animation before the picture. */
const SETTLE_MS = 600;
/** How long a marker may take to appear before it counts as missing. */
const MARKER_MS = 5_000;
/** How long one click or wait of a shot may take. */
const STEP_MS = 15_000;
const ONLY = (process.env.HELP_ARTICLES ?? "").split(",").filter(Boolean);
const unknown = ONLY.filter((a) => !SHOTS.some((s) => s.article === a));
if (unknown.length) throw new Error(`HELP_ARTICLES names no shots: ${unknown.join(", ")}`);
const TAKEN = SHOTS.filter((s) => ONLY.length === 0 || ONLY.includes(s.article));
const round = (v: number) => Math.round(v * 10_000) / 10_000;

function messages(locale: HelpLocale): (key: string) => string {
  const all = JSON.parse(
    readFileSync(path.join(ROOT, "messages", `${locale}.json`), "utf8"),
  ) as Record<string, unknown>;
  return (key) => {
    const found = key
      .split(".")
      .reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], all);
    if (typeof found !== "string") throw new Error(`no message ${key} in ${locale}`);
    return found;
  };
}

async function context(browser: Browser, device: HelpDevice, storageState?: string) {
  const size = SIZES[device];
  const ctx = await browser.newContext({
    ...(device === "phone" ? devices["Pixel 7"] : devices["Desktop Chrome"]),
    viewport: size.viewport,
    deviceScaleFactor: size.scale,
    colorScheme: "light",
    timezoneId: "Europe/Chisinau",
    storageState,
    // Headless Chromium says "blocked"; a person's browser asks (push notifications, ADR-119).
    permissions: ["notifications"],
  });
  await ctx.addInitScript(() => window.localStorage.setItem("ui-theme", "light"));
  // A click or wait in `prepare` that finds nothing fails that shot instead of hanging the run.
  ctx.setDefaultTimeout(STEP_MS);
  ctx.setDefaultNavigationTimeout(60_000);
  return ctx;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** The run retires the database's admins, so it refuses anything but a local database and app. */
function refuseRemote(): void {
  const checks: [string, string | undefined][] = [
    ["DATABASE_URL", process.env.DATABASE_URL],
    ["E2E_BASE_URL", process.env.E2E_BASE_URL ?? "http://localhost"],
  ];
  for (const [name, value] of checks) {
    const host = value ? new URL(value).hostname : "";
    if (!LOCAL_HOSTS.has(host))
      throw new Error(`help:screens runs only against a local ${name}, not "${host}"`);
  }
}

test("help screenshots", async ({ browser }) => {
  if (existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
  refuseRemote();
  const state = path.join(tmpdir(), `help-screens-state-${process.pid}.json`);
  const login = await context(browser, "desktop");
  const page = await login.newPage();
  page.context().setDefaultNavigationTimeout(60_000);
  await setPasswordFromLink(page, await freshFirstAdmin(EMAIL, "Demo Admin"));
  await signIn(page, EMAIL);
  await login.storageState({ path: state });
  await login.close();

  const files = new Map<string, HelpScreenFile>();
  const problems: { article: string; message: string }[] = [];
  for (const device of HELP_DEVICES) {
    const ctx = await context(browser, device, state);
    for (const locale of HELP_LOCALES) {
      const label = messages(locale);
      for (const shot of TAKEN) {
        const p = await ctx.newPage();
        const c: ShotContext = { page: p, label };
        const where = `${shot.article}/${shot.id} ${locale} ${device}`;
        try {
          await p.goto(`/${locale}${shot.path(c)}`, { waitUntil: "networkidle" });
          await shot.prepare?.(c);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          problems.push({ article: shot.article, message: `${where}: ${message.split("\n")[0]}` });
          if (process.env.HELP_DEBUG)
            await p.screenshot({
              path: path.join(
                tmpdir(),
                `help-failed-${shot.article}-${shot.id}-${locale}-${device}.png`,
              ),
            });
          await p.close();
          continue;
        }
        await p.waitForTimeout(SETTLE_MS);
        const { width, height } = SIZES[device].viewport;
        const markers: HelpMarker[] = [];
        for (const m of shot.markers) {
          const box = await m
            .find(c)
            .boundingBox({ timeout: MARKER_MS })
            .catch(() => null);
          if (!box) {
            // A phone layout may hide a part; on a desktop every named part must be there.
            if (device === "desktop")
              problems.push({
                article: shot.article,
                message: `${where}: marker ${m.n} not found`,
              });
            continue;
          }
          const x0 = Math.max(0, box.x);
          const y0 = Math.max(0, box.y);
          const x1 = Math.min(width, box.x + box.width);
          const y1 = Math.min(height, box.y + box.height);
          if (x1 <= x0 || y1 <= y0) continue; // below the fold on this device
          markers.push({
            n: m.n,
            x: round(x0 / width),
            y: round(y0 / height),
            w: round((x1 - x0) / width),
            h: round((y1 - y0) / height),
          });
        }
        const file = path.join(ROOT, "public", shotPath(shot.article, shot.id, locale, device));
        mkdirSync(path.dirname(file), { recursive: true });
        await p.screenshot({
          path: file,
          type: "jpeg",
          quality: JPEG_QUALITY,
          animations: "disabled",
        });
        const record = files.get(shot.article) ?? {};
        const byLocale = (record[shot.id] ??= {});
        const byDevice = (byLocale[locale] ??= {});
        byDevice[device] = {
          width: width * SIZES[device].scale,
          height: height * SIZES[device].scale,
          markers,
        };
        files.set(shot.article, record);
        await p.close();
      }
    }
    await ctx.close();
  }
  // A broken article keeps its old record; its new pictures must be retaken before a commit.
  const broken = new Set(problems.map((p) => p.article));
  for (const [article, record] of files) {
    if (broken.has(article)) continue;
    const file = path.join(ROOT, "src", "modules", "help", "screens", `${article}.json`);
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  }
  if (problems.length)
    throw new Error(
      `help screenshots incomplete (retake these articles before committing):\n${problems
        .map((p) => p.message)
        .join("\n")}`,
    );
});
