import { describe, expect, it } from "vitest";

import type { PermissionCode, UserActor } from "@/platform/actor";
import { Forbidden } from "@/platform/problem";

import { getHelpArticle, getHelpForPage, listHelpArticles, searchHelp } from "./read";

function reader(...permissions: PermissionCode[]): UserActor {
  return {
    kind: "user",
    userId: "00000000-0000-7000-8000-000000000002",
    role: "servicing",
    permissions: new Set(permissions),
    requestId: "help-test",
  };
}

const servicing = reader("help.read", "servicing.read");
const outsider = reader("help.read");

describe("help services", () => {
  it("refuse a reader without help.read", async () => {
    await expect(
      getHelpForPage(reader(), { path: "/servicing/board", locale: "ru" }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("return the page's article in the reader's language", async () => {
    const ru = await getHelpForPage(servicing, { path: "/servicing/board", locale: "ru" });
    expect(ru?.id).toBe("elevator-board");
    expect(ru?.text.title).toBe("Панель Лифтов");
    const ro = await getHelpForPage(servicing, {
      path: "/servicing/board?view=board",
      locale: "ro",
    });
    expect(ro?.text.title).toBe("Panoul Ascensoarelor");
  });

  it("give each screenshot in the reader's language, with its caption and both devices", async () => {
    const view = await getHelpArticle(servicing, { id: "elevator-board", locale: "en" });
    expect(view?.screenshots.map((s) => s.id)).toEqual(["board", "card"]);
    const board = view?.screenshots[0];
    expect(board?.caption).toMatch(/^The elevator list/);
    expect(board?.pictures.map((p) => [p.device, p.src])).toEqual([
      ["desktop", "/help/elevator-board/board.en.desktop.jpg"],
      ["phone", "/help/elevator-board/board.en.phone.jpg"],
    ]);
    expect(board?.pictures[0]?.markers.length).toBeGreaterThan(0);
  });

  it("fall back to Romanian for an unknown language", async () => {
    const view = await getHelpArticle(servicing, { id: "elevator-board", locale: "de" });
    expect(view?.text.title).toBe("Panoul Ascensoarelor");
  });

  it("hide an article from a reader who may not open its page", async () => {
    expect(await getHelpForPage(outsider, { path: "/servicing/board", locale: "en" })).toBeNull();
    expect(await getHelpArticle(outsider, { id: "elevator-board", locale: "en" })).toBeNull();
    const listed = await listHelpArticles(outsider, { locale: "en" });
    expect(listed.map((a) => a.id)).not.toContain("elevator-board");
    expect(listed.map((a) => a.id).sort()).toEqual(["home", "notifications", "phone-scan"]);
    const found = await searchHelp(outsider, { query: "elevator", locale: "en" });
    expect(found.map((a) => a.id)).not.toContain("elevator-board");
  });

  it("offer an on-screen guide only to a reader who can finish the job", async () => {
    const guides = async (...extra: PermissionCode[]) => {
      const view = await getHelpArticle(reader("help.read", "servicing.read", ...extra), {
        id: "stops",
        locale: "ru",
      });
      return view?.guides;
    };
    expect(await guides()).toEqual([]);
    const shown = await guides("servicing.idle.confirm", "servicing.idle.write");
    expect(shown?.map((g) => g.id)).toContain("confirm-stop");
    // The bubble shows the article's own steps, in the reader's language.
    const view = await getHelpArticle(servicing, { id: "stops", locale: "ru" });
    const first = shown![0]!;
    expect(first.title).toBe(view!.text.howTo[first.howTo]!.title);
    expect(view!.text.howTo[first.howTo]!.steps).toContain(first.steps[0]!.text);
  });

  it("return null for a page without an article", async () => {
    expect(await getHelpForPage(servicing, { path: "/payroll", locale: "en" })).toBeNull();
  });

  it("find articles by a word of their text in every language", async () => {
    for (const [locale, word] of [
      ["ro", "abonament"],
      ["ru", "простоя"],
      ["en", "deduction"],
    ] as const) {
      const hits = await searchHelp(servicing, { query: word, locale });
      expect(
        hits.map((h) => h.id),
        `${locale} ${word}`,
      ).toContain("elevator-board");
    }
    expect(await searchHelp(servicing, { query: "zzzz", locale: "en" })).toEqual([]);
  });
});
