import { causeId, command, hashCode, startCode, tgDisplayName, utcDay } from "./ids";

describe("telegram helpers", () => {
  it("derives a stable uuid from its cause", () => {
    const a = causeId("reply", 1, "x");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(causeId("reply", 1, "x")).toBe(a);
    expect(causeId("reply", 1, "y")).not.toBe(a);
    expect(causeId("reply", "1x")).not.toBe(causeId("reply1", "x"));
  });

  it("hashes codes to hex", () => {
    expect(hashCode("abc")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reads start codes and commands", () => {
    expect(startCode("/start ABCD1234efgh")).toBe("ABCD1234efgh");
    expect(startCode("/start@lift_bot ABCD1234efgh")).toBe("ABCD1234efgh");
    expect(startCode("/start")).toBeNull();
    expect(startCode("/start short")).toBeNull();
    expect(startCode("/start ABCD1234 extra")).toBeNull();
    expect(command("/Help@lift_bot")).toBe("help");
    expect(command("/mylifts now")).toBe("mylifts");
    expect(command("hello /help")).toBeNull();
    expect(command(undefined)).toBeNull();
  });

  it("formats names and days", () => {
    expect(tgDisplayName({ first_name: "Ion", last_name: "Rusu" })).toBe("Ion Rusu");
    expect(tgDisplayName({ first_name: "Ion" })).toBe("Ion");
    expect(utcDay(new Date("2026-12-13T23:59:00Z"))).toBe("2026-12-13");
  });
});
