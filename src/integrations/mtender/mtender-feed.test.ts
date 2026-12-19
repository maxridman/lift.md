import { describe, expect, it, vi } from "vitest";

import { createMtenderFeed, MtenderError } from "./mtender-feed";

const OCID = "ocds-b3wdp1-MD-1796914483022";

function respond(...answers: (Response | Error)[]) {
  const fetch = vi.fn(async () => {
    const next = answers.shift();
    if (!next) throw new Error("no more answers");
    if (next instanceof Error) throw next;
    return next;
  });
  const sleep = vi.fn(async () => undefined);
  return {
    feed: createMtenderFeed({ fetch: fetch as typeof globalThis.fetch, sleep }),
    fetch,
    sleep,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("MTender feed", () => {
  it("reads a page of the change feed and its next offset", async () => {
    const { feed, fetch } = respond(
      json({
        data: [{ ocid: OCID, date: "2026-12-18T02:08:39Z" }],
        offset: "2026-12-18T02:08:39.123Z",
      }),
    );
    const page = await feed.listChanged("2026-12-18T00:00:00Z");
    expect(page).toEqual({
      ids: [{ ocid: OCID, changedAt: "2026-12-18T02:08:39Z" }],
      next: "2026-12-18T02:08:39.123Z",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://public.mtender.gov.md/tenders/?offset=2026-12-18T00%3A00%3A00Z",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("keeps the cursor when nothing changed", async () => {
    const { feed } = respond(json({ data: [], offset: "2026-12-19T00:00:00Z" }));
    expect(await feed.listChanged("2026-12-18T00:00:00Z")).toEqual({
      ids: [],
      next: "2026-12-18T00:00:00Z",
    });
  });

  it("reads an empty object as the end of the feed (MTender, offset past the last change)", async () => {
    const { feed, fetch } = respond(json({}));
    expect(await feed.listChanged("2026-12-25T00:00:00Z")).toEqual({
      ids: [],
      next: "2026-12-25T00:00:00Z",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries an empty 200, an error object and a 503, then succeeds", async () => {
    const { feed, sleep } = respond(
      new Response("", { status: 200 }),
      json({ message: "connect EHOSTUNREACH" }),
      json({ records: [] }),
    );
    expect(await feed.getProcess(OCID)).toEqual({ records: [] });
    expect(sleep).toHaveBeenCalledTimes(2);

    const third = respond(new Response("x", { status: 503 }), json({ records: [1] }));
    expect(await third.feed.getProcess(OCID)).toEqual({ records: [1] });
  });

  it("gives up after three attempts", async () => {
    const { feed, fetch } = respond(
      new TypeError("fetch failed"),
      new TypeError("x"),
      new TypeError("y"),
    );
    await expect(feed.getProcess(OCID)).rejects.toThrow(MtenderError);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry a 404 or a refused id, and never builds a path from a bad id", async () => {
    const { feed, fetch } = respond(new Response("no", { status: 404 }));
    await expect(feed.getProcess(OCID)).rejects.toThrow("HTTP 404");
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(feed.getProcess("../admin")).rejects.toThrow("not a process id");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses a change feed with an unexpected id", async () => {
    const bad = () =>
      json({ data: [{ ocid: "x/../y", date: "2026-12-18T00:00:00Z" }], offset: "z" });
    const { feed } = respond(bad(), bad(), bad());
    await expect(feed.listChanged("2026-12-18T00:00:00Z")).rejects.toThrow(
      "unexpected change feed",
    );
  });

  it("refuses an oversized answer without retrying", async () => {
    const big = new Response("{}", { headers: { "content-length": String(50 * 1024 * 1024) } });
    const { feed, fetch } = respond(big);
    await expect(feed.getProcess(OCID)).rejects.toThrow("too large");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops reading a chunked answer once it passes the cap", async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        if (sent > 40) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const { feed } = respond(new Response(stream));
    await expect(feed.getProcess(OCID)).rejects.toThrow("too large");
    expect(sent).toBeLessThan(25);
  });
});
