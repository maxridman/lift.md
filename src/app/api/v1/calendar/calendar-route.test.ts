import { beforeEach, describe, expect, it, vi } from "vitest";

import { createLogger } from "@/platform/logger/logger";

const tasks = vi.hoisted(() => ({ readCalendarFeed: vi.fn() }));
const lines = vi.hoisted(() => [] as string[]);

vi.mock("@/modules/tasks", () => tasks);
vi.mock("@/platform/db", () => ({ getDb: () => ({}) }));
vi.mock("@/platform/env", () => ({
  serverEnv: () => ({ APP_URL: "https://crm.example", CLIENT_IP_HEADER: "x-real-ip" }),
}));
vi.mock("@/platform/logger", () => ({
  logger: () => createLogger({ destination: { write: (line: string) => void lines.push(line) } }),
}));

import { GET } from "./[token]/route";

/** The address a calendar app subscribes to (ADR-099); what it holds is in tasks-calendar.test.ts. */
const TOKEN = "q".repeat(43);
let visitor = 0;

const get = (segment = `${TOKEN}.ics`, ip = `203.0.113.${visitor}`) =>
  GET(
    new Request(`https://crm.example/api/v1/calendar/${segment}`, {
      headers: { "x-real-ip": ip },
    }),
    { params: Promise.resolve({ token: segment }) },
  );

beforeEach(() => {
  visitor += 1;
  lines.length = 0;
  tasks.readCalendarFeed.mockReset();
});

describe("GET /api/v1/calendar/{token}.ics", () => {
  it("answers the file as private text/calendar", async () => {
    tasks.readCalendarFeed.mockResolvedValue("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("BEGIN:VCALENDAR");
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(tasks.readCalendarFeed).toHaveBeenCalledWith({}, { token: TOKEN, name: "lift.md CRM" });
  });

  it("gives one 404 for every link that doesn't open", async () => {
    tasks.readCalendarFeed.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("limits reads per address before looking the link up", async () => {
    tasks.readCalendarFeed.mockResolvedValue(null);
    const ip = "203.0.113.250";
    for (let i = 0; i < 30; i += 1) expect((await get(undefined, ip)).status).toBe(404);
    const res = await get(undefined, ip);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(tasks.readCalendarFeed).toHaveBeenCalledTimes(30);
  });

  it("logs a failure without the secret", async () => {
    tasks.readCalendarFeed.mockRejectedValue(new Error("db down"));
    const res = await get();
    expect(res.status).toBe(500);
    expect(lines.join("\n")).toContain("calendar feed failed");
    expect(lines.join("\n")).not.toContain(TOKEN);
  });
});
