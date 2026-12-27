import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createLogger } from "@/platform/logger/logger";

const files = vi.hoisted(() => ({ openLink: vi.fn(), downloadFromLink: vi.fn() }));
const lines = vi.hoisted(() => [] as string[]);

vi.mock("@/modules/files", () => ({
  ...files,
  linkCookieName: () => "lift_link_abc",
  visitorAddress: (ip: string) => ip,
}));
vi.mock("@/composition", () => ({ appStorage: () => ({}) }));
vi.mock("@/platform/db", () => ({ getDb: () => ({}) }));
vi.mock("@/platform/env", () => ({
  serverEnv: () => ({
    APP_URL: "https://crm.example",
    APP_ENV: "production",
    CLIENT_IP_HEADER: "x-real-ip",
  }),
}));
vi.mock("@/platform/logger", () => ({
  logger: () => createLogger({ destination: { write: (line: string) => void lines.push(line) } }),
}));

import { NextRequest } from "next/server";

import { GET, HEAD } from "./[token]/files/[id]/route";
import { POST } from "./[token]/route";

/** The two addresses a visitor's browser calls (ADR-111); what they decide is in files-links.test.ts. */
const TOKEN = "k".repeat(43);
const WORDS = ["made", "up", "words"].join("-");
const FILE = "019b0000-0000-7000-8000-000000000001";
let visitor = 0;

const post = (body: string, headers: Record<string, string> = {}) =>
  POST(
    new Request(`https://crm.example/api/v1/public/links/${TOKEN}`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-real-ip": `198.51.100.${visitor}`,
        ...headers,
      },
      body,
    }),
    { params: Promise.resolve({ token: TOKEN }) },
  );
const get = (id = FILE) =>
  GET(
    new NextRequest(`https://crm.example/api/v1/public/links/${TOKEN}/files/${id}?l=ru`, {
      headers: { "x-real-ip": `198.51.100.${visitor}` },
    }),
    {
      params: Promise.resolve({ token: TOKEN, id }),
    },
  );

beforeEach(() => {
  visitor += 1;
  lines.length = 0;
});
afterEach(() => vi.clearAllMocks());

describe("the password of an external link", () => {
  it("sets the link's own cookie and goes back to its page", async () => {
    const until = new Date("2026-12-28T10:00:00Z");
    files.openLink.mockResolvedValue({ status: "open", cookie: "signed", until });
    const response = await post(`password=${WORDS}&locale=ru`);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/ru/s/${TOKEN}`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("set-cookie")).toBe(
      `lift_link_abc=signed; Path=/; HttpOnly; SameSite=Strict; Expires=${until.toUTCString()}; Secure`,
    );
  });

  it.each([
    ["wrong", "?e=wrong"],
    ["wait", "?e=wait"],
    ["gone", ""],
  ])("goes back without a cookie when the answer is %s", async (status, query) => {
    files.openLink.mockResolvedValue({ status });
    const response = await post("password=x&locale=xx");
    expect(response.headers.get("location")).toBe(`/ro/s/${TOKEN}${query}`);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("takes only a small form, and not from another site", async () => {
    expect((await post("password=x", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post("{}", { "content-type": "application/json" })).status).toBe(415);
    expect((await post(`password=${"x".repeat(5000)}`)).status).toBe(413);
    expect(files.openLink).not.toHaveBeenCalled();
  });

  it("logs a failure without the address, the password or a name", async () => {
    files.openLink.mockRejectedValue(
      new Error(`Failed query: select 1\nparams: ${TOKEN},${WORDS},plan.pdf`),
    );
    const response = await post(`password=${WORDS}&locale=en`);
    expect(response.headers.get("location")).toBe(`/en/s/${TOKEN}?e=failed`);
    const log = lines.join("");
    expect(log).toContain("external link request failed");
    for (const secret of [TOKEN, WORDS, "plan.pdf"]) expect(log).not.toContain(secret);
  });

  it("makes one address wait after too many requests", async () => {
    files.openLink.mockResolvedValue({ status: "gone" });
    const statuses = [];
    for (let i = 0; i < 70; i++) statuses.push((await post("password=x")).status);
    expect(statuses[0]).toBe(303);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("a download from an external link", () => {
  it("goes to the storage, and wants a clean file in production", async () => {
    files.downloadFromLink.mockResolvedValue({ status: "ok", url: "https://storage.example/x" });
    const response = await get();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://storage.example/x");
    expect(files.downloadFromLink.mock.calls[0]?.[3]).toEqual({ requireClean: true });
  });

  it("says on the page why there is no file", async () => {
    files.downloadFromLink.mockResolvedValue({ status: "file" });
    expect((await get()).headers.get("location")).toBe(`/ru/s/${TOKEN}?e=file`);
    files.downloadFromLink.mockResolvedValue({ status: "gone" });
    expect((await get()).headers.get("location")).toBe(`/ru/s/${TOKEN}`);
    expect((await get("not-an-id")).headers.get("location")).toBe(`/ru/s/${TOKEN}?e=file`);
  });

  it("isn't counted for a preview that only asks", () => {
    expect(HEAD().status).toBe(405);
  });
});
