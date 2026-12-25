import { createHmac } from "node:crypto";

import fc from "fast-check";

import { checkInitData, INIT_DATA_MAX_AGE_SECONDS, liftCodeFromStartParam } from "./init-data";

const TOKEN = "123456:TEST-token_for-unit-tests";
const NOW = new Date("2026-12-13T20:00:00Z");
const nowSec = Math.floor(NOW.getTime() / 1000);

/** Signs fields the way Telegram does (core.telegram.org/bots/webapps, "Validating data"). */
function sign(fields: Record<string, string>, token = TOKEN): string {
  const check = Object.entries(fields)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

const USER = JSON.stringify({
  id: 987654321,
  first_name: "Ion",
  last_name: "Popescu",
  username: "ion_p",
  language_code: "ro",
});

function fields(over: Record<string, string> = {}): Record<string, string> {
  return {
    auth_date: String(nowSec - 10),
    query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
    user: USER,
    signature: "c2lnbmF0dXJl",
    ...over,
  };
}

describe("checkInitData", () => {
  it("accepts data Telegram signed and returns the user and start parameter", () => {
    const raw = sign(fields({ start_param: "lift_L-000123" }));
    const result = checkInitData(raw, { botToken: TOKEN, now: NOW });
    expect(result).toEqual({
      ok: true,
      tgUserId: 987654321,
      username: "ion_p",
      name: "Ion Popescu",
      languageCode: "ro",
      startParam: "lift_L-000123",
      hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      authDate: new Date((nowSec - 10) * 1000),
    });
  });

  it("refuses a changed field", () => {
    const raw = sign(fields()).replace("Ion", "Ivan");
    expect(checkInitData(raw, { botToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "bad_hash",
    });
  });

  it("refuses data signed with another bot's token", () => {
    const raw = sign(fields(), "999:other-bot-token");
    expect(checkInitData(raw, { botToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "bad_hash",
    });
  });

  it("refuses data older than the limit and data from the future", () => {
    const old = sign(fields({ auth_date: String(nowSec - INIT_DATA_MAX_AGE_SECONDS - 1) }));
    expect(checkInitData(old, { botToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "stale",
    });
    const edge = sign(fields({ auth_date: String(nowSec - INIT_DATA_MAX_AGE_SECONDS) }));
    expect(checkInitData(edge, { botToken: TOKEN, now: NOW }).ok).toBe(true);
    const future = sign(fields({ auth_date: String(nowSec + 120) }));
    expect(checkInitData(future, { botToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "stale",
    });
  });

  it("refuses malformed input", () => {
    const cases: string[] = [
      "",
      "x".repeat(8193),
      new URLSearchParams(fields()).toString(), // no hash
      sign(fields({ auth_date: "soon" })),
      sign(fields({ user: "{not json" })),
      sign(fields({ user: "null" })),
      sign(fields({ user: "7" })),
      sign(fields({ user: JSON.stringify({ id: -5, first_name: "x" }) })),
      sign(fields({ user: JSON.stringify({ id: 1.5, first_name: "x" }) })),
      sign(fields({ user: JSON.stringify({ id: 5 }) })), // no first_name
      sign({ auth_date: String(nowSec), query_id: "q" }), // no user
      sign(fields({ start_param: "bad param!" })),
      sign(fields()).replace(/hash=[0-9a-f]+/, "hash=abc"), // not 64 hex characters
      `${sign(fields())}&user=x`, // a repeated key is ambiguous
    ];
    for (const raw of cases) {
      expect(checkInitData(raw, { botToken: TOKEN, now: NOW })).toEqual({
        ok: false,
        reason: "malformed",
      });
    }
  });

  it("refuses to check anything without a bot token", () => {
    expect(() => checkInitData(sign(fields()), { botToken: "", now: NOW })).toThrow();
  });

  it("accepts only the exact signed text (property)", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 40 }),
        fc.string({ minLength: 1, maxLength: 40 }),
        (name, forged) => {
          const good = sign(fields({ user: JSON.stringify({ id: 42, first_name: name }) }));
          const forgedUser = encodeURIComponent(JSON.stringify({ id: 43, first_name: forged }));
          const tampered = good.replace(/user=[^&]+/, `user=${forgedUser}`);
          expect(checkInitData(tampered, { botToken: TOKEN, now: NOW }).ok).toBe(false);
          expect(checkInitData(good, { botToken: `${TOKEN}x`, now: NOW }).ok).toBe(false);
          expect(checkInitData(good, { botToken: TOKEN, now: NOW }).ok).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("liftCodeFromStartParam", () => {
  it("reads lift codes only", () => {
    expect(liftCodeFromStartParam("lift_L10001")).toBe("L10001");
    expect(liftCodeFromStartParam("lift_P10002")).toBe("P10002");
    expect(liftCodeFromStartParam("lift_L1000")).toBeNull();
    expect(liftCodeFromStartParam("lift_BO1042P2")).toBeNull();
    expect(liftCodeFromStartParam("lift_L-000123")).toBeNull();
    expect(liftCodeFromStartParam("other")).toBeNull();
    expect(liftCodeFromStartParam(null)).toBeNull();
  });
});
