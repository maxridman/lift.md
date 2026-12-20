import { describe, expect, it } from "vitest";

import {
  cleanText,
  latestRelease,
  localText,
  mergeFeed,
  nextStatus,
  READ_KEY,
  type Release,
  releaseKey,
} from "./news";

const release = (name: string, date: string, n = 1): Release => ({
  name,
  date,
  items: Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    section: "overview",
    text: { ro: "Nou", ru: "Новое", en: "New" },
  })),
});

describe("localText", () => {
  it("shows the reader's language, else Romanian, else any written one", () => {
    expect(localText({ ro: "Bună", ru: "Привет" }, "ru")).toBe("Привет");
    expect(localText({ ro: "Bună", ru: "Привет" }, "en")).toBe("Bună");
    expect(localText({ en: "Hello" }, "ru")).toBe("Hello");
    expect(localText({ ru: "  " }, "ru")).toBe("");
  });

  it("keeps only the written languages", () => {
    expect(cleanText({ ro: " a ", ru: " ", en: "" })).toEqual({ ro: "a" });
  });
});

describe("releases", () => {
  it("names the number of changes in the read key, so new changes show again", () => {
    expect(releaseKey(release("next", "2026-12-20", 3))).toBe("version:next#3");
    expect(READ_KEY.test("version:next#3")).toBe(true);
    expect(READ_KEY.test("version:2026.12.27#12")).toBe(true);
    expect(READ_KEY.test("post:0190a3c2-7c1d-7f00-8000-000000000001")).toBe(true);
    expect(READ_KEY.test("version:../x#1")).toBe(false);
    expect(READ_KEY.test("post:------------------------------------")).toBe(false);
  });

  it("finds the newest version", () => {
    expect(
      latestRelease([release("2026.12.20", "2026-12-20"), release("next", "2026-12-27")])?.name,
    ).toBe("next");
    expect(latestRelease([])).toBeNull();
  });

  it("counts a day's updates as numbers, so update 10 is newer than update 9", () => {
    expect(
      latestRelease([release("2026.12.20.9", "2026-12-20"), release("2026.12.20.10", "2026-12-20")])
        ?.name,
    ).toBe("2026.12.20.10");
    expect(READ_KEY.test("version:2026.12.20.10#3")).toBe(true);
  });
});

describe("mergeFeed", () => {
  const post = (
    id: string,
    at: string,
    kind: "event" | "important",
    pinnedUntil: string | null = null,
  ) => ({
    id,
    kind,
    publishedAt: new Date(at),
    pinnedUntil,
  });

  it("puts pinned Important posts on top, then everything newest first", () => {
    const feed = mergeFeed(
      [release("next", "2026-12-20")],
      [
        post("a", "2026-12-18T10:00:00Z", "important", "2026-12-21"),
        post("b", "2026-12-21T10:00:00Z", "event"),
        post("c", "2026-12-19T10:00:00Z", "important", "2026-12-19"),
      ],
      "2026-12-21",
    );
    expect(feed.map((e) => (e.type === "post" ? e.post.id : e.release.name))).toEqual([
      "a",
      "b",
      "next",
      "c",
    ]);
    expect(feed[0]).toMatchObject({ type: "post", pinned: true });
    expect(feed[3]).toMatchObject({ type: "post", pinned: false });
  });

  it("keeps every update of a day, newest first", () => {
    const feed = mergeFeed(
      ["1", "2", "10"].map((n) => release(`2026.12.20.${n}`, "2026-12-20")),
      [],
      "2026-12-21",
    );
    expect(feed.map((e) => (e.type === "release" ? e.release.name : ""))).toEqual([
      "2026.12.20.10",
      "2026.12.20.2",
      "2026.12.20.1",
    ]);
  });
});

describe("nextStatus", () => {
  it("lets publishers publish and others only propose", () => {
    expect(nextStatus(null, "publish", true)).toEqual({ status: "published" });
    expect(nextStatus(null, "publish", false)).toEqual({ problem: "publish_not_allowed" });
    expect(nextStatus(null, "propose", false)).toEqual({ status: "proposed" });
    expect(nextStatus("proposed", "publish", true)).toEqual({ status: "published" });
    expect(nextStatus("draft", "draft", false)).toEqual({ status: "draft" });
    // A proposal never goes back to a draft: it stays with the publishers until they decide.
    expect(nextStatus("proposed", "draft", false)).toEqual({ status: "proposed" });
    expect(nextStatus("proposed", "draft", true)).toEqual({ status: "proposed" });
  });

  it("keeps closed posts closed, but a publisher may correct a published one", () => {
    expect(nextStatus("published", "publish", true)).toEqual({ status: "published" });
    expect(nextStatus("published", "draft", true)).toEqual({ problem: "post_closed" });
    expect(nextStatus("declined", "propose", false)).toEqual({ problem: "post_closed" });
    expect(nextStatus("archived", "publish", true)).toEqual({ problem: "post_closed" });
  });
});
