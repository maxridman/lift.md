import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { HELP_ARTICLES } from "./articles";
import { HELP_DEVICES, HELP_LOCALES, shotPath } from "./engine/article";
import { HELP_SCREENS } from "./screens";

/**
 * Help screenshots (ADR-100): every picture an article names was taken, in
 * every language and on both devices, and its marker numbers are the
 * article's screen parts. Fails until `pnpm help:screens` has been run for a
 * new shot, so an article never shows a broken picture.
 */
const PUBLIC = path.join(process.cwd(), "public");
const withShots = HELP_ARTICLES.filter((a) => (a.screenshots ?? []).length > 0);

describe("help screenshots", () => {
  it("records shots only for real articles and the shots they name", () => {
    for (const [id, file] of Object.entries(HELP_SCREENS)) {
      const article = HELP_ARTICLES.find((a) => a.id === id);
      expect(article, id).toBeDefined();
      expect(Object.keys(file).sort(), id).toEqual([...(article?.screenshots ?? [])].sort());
    }
  });

  it.each(withShots.map((a) => [a.id, a] as const))("%s: every shot is taken", (_, article) => {
    const file = HELP_SCREENS[article.id] ?? {};
    for (const shot of article.screenshots ?? []) {
      for (const locale of HELP_LOCALES) {
        for (const device of HELP_DEVICES) {
          const taken = file[shot]?.[locale]?.[device];
          const where = `${shot} ${locale} ${device}`;
          expect(taken, where).toBeDefined();
          expect(
            existsSync(path.join(PUBLIC, shotPath(article.id, shot, locale, device))),
            where,
          ).toBe(true);
          for (const m of taken?.markers ?? []) {
            expect(m.n, where).toBeGreaterThanOrEqual(1);
            expect(m.n, where).toBeLessThanOrEqual(article.text[locale].screen.length);
            expect(m.x + m.w, where).toBeLessThanOrEqual(1.0001);
            expect(m.y + m.h, where).toBeLessThanOrEqual(1.0001);
          }
        }
      }
    }
  });

  it.each(withShots.map((a) => [a.id, a] as const))(
    "%s: on a desktop every screen part is numbered on some shot, and each shot has a caption",
    (_, article) => {
      const file = HELP_SCREENS[article.id] ?? {};
      for (const locale of HELP_LOCALES) {
        const numbered = new Set(
          (article.screenshots ?? []).flatMap((shot) =>
            (file[shot]?.[locale]?.desktop?.markers ?? []).map((m) => m.n),
          ),
        );
        const parts = article.text[locale].screen.map((_, i) => i + 1);
        expect(
          [...numbered].sort((a, b) => a - b),
          locale,
        ).toEqual(parts);
        expect(article.text[locale].captions?.length ?? 0, locale).toBe(
          article.screenshots?.length,
        );
      }
    },
  );

  it("keeps no picture that no article names", () => {
    const dir = path.join(PUBLIC, "help");
    if (!existsSync(dir)) return;
    const named = new Set(
      withShots.flatMap((a) =>
        (a.screenshots ?? []).flatMap((shot) =>
          HELP_LOCALES.flatMap((l) => HELP_DEVICES.map((d) => shotPath(a.id, shot, l, d))),
        ),
      ),
    );
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map(
        (f) =>
          `/${path.relative(PUBLIC, path.join(f.parentPath, f.name)).split(path.sep).join("/")}`,
      );
    expect(files.filter((f) => !named.has(f))).toEqual([]);
  });
});
