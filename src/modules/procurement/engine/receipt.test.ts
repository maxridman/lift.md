import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { canCancel, fromMilli, receive, statusOfLines, toMilli } from "./receipt";

const line = (id: string, quantity: string, received = "0") => ({ id, quantity, received });

describe("quantities", () => {
  it("convert between text with up to 3 decimals and whole thousandths", () => {
    expect(toMilli("2")).toBe(2000);
    expect(toMilli("1.5")).toBe(1500);
    expect(toMilli("0.125")).toBe(125);
    expect(toMilli("2.000")).toBe(2000);
    expect(fromMilli(1500)).toBe("1.5");
    expect(fromMilli(2000)).toBe("2");
    expect(fromMilli(125)).toBe("0.125");
  });

  it("refuse anything that is not a plain quantity", () => {
    expect(() => toMilli("1.2345")).toThrow();
    expect(() => toMilli("-1")).toThrow();
    expect(() => toMilli("1e3")).toThrow();
  });
});

describe("statusOfLines", () => {
  it("follows what has arrived", () => {
    expect(statusOfLines([line("a", "2"), line("b", "1")])).toBe("ordered");
    expect(statusOfLines([line("a", "2", "1"), line("b", "1")])).toBe("partially_received");
    expect(statusOfLines([line("a", "2", "2"), line("b", "1", "1")])).toBe("received");
  });
});

describe("receive", () => {
  it("adds what arrived and moves the status", () => {
    const result = receive(
      "ordered",
      [line("a", "2"), line("b", "1")],
      [{ lineId: "a", quantity: "1.5" }],
    );
    expect(result).toEqual({
      ok: true,
      lines: [
        { id: "a", received: "1.5", added: "1.5" },
        { id: "b", received: "0", added: "0" },
      ],
      status: "partially_received",
    });
  });

  it("completes the request when everything is in", () => {
    const result = receive(
      "partially_received",
      [line("a", "2", "1.5"), line("b", "1")],
      [
        { lineId: "a", quantity: "0.5" },
        { lineId: "b", quantity: "1" },
      ],
    );
    expect(result).toMatchObject({ ok: true, status: "received" });
  });

  it("refuses more than was ordered, unknown lines, nothing at all and a request not ordered", () => {
    const lines = [line("a", "2", "1")];
    expect(receive("ordered", lines, [{ lineId: "a", quantity: "1.001" }])).toEqual({
      ok: false,
      code: "over_receipt",
      lineId: "a",
    });
    expect(receive("ordered", lines, [{ lineId: "x", quantity: "1" }])).toEqual({
      ok: false,
      code: "unknown_line",
      lineId: "x",
    });
    expect(receive("ordered", lines, [{ lineId: "a", quantity: "0" }])).toEqual({
      ok: false,
      code: "nothing_received",
    });
    expect(receive("ordered", lines, [])).toEqual({ ok: false, code: "nothing_received" });
    expect(receive("new", lines, [{ lineId: "a", quantity: "1" }])).toEqual({
      ok: false,
      code: "not_ordered",
    });
    expect(receive("received", lines, [{ lineId: "a", quantity: "1" }])).toEqual({
      ok: false,
      code: "not_ordered",
    });
  });

  it("adds two receipts of the same line together", () => {
    const result = receive(
      "ordered",
      [line("a", "3")],
      [
        { lineId: "a", quantity: "1" },
        { lineId: "a", quantity: "1" },
      ],
    );
    expect(result).toMatchObject({ ok: true, lines: [{ id: "a", received: "2", added: "2" }] });
  });

  it("property: never more than ordered, never less than before, status follows the lines", () => {
    const qty = fc.integer({ min: 1, max: 5_000_000 });
    fc.assert(
      fc.property(
        fc.array(fc.tuple(qty, fc.nat(), fc.nat({ max: 6_000_000 })), {
          minLength: 1,
          maxLength: 6,
        }),
        (spec) => {
          const lines = spec.map(([q, r], i) =>
            line(`l${i}`, fromMilli(q), fromMilli(Math.min(r, q))),
          );
          const receipts = spec.map(([, , add], i) => ({
            lineId: `l${i}`,
            quantity: fromMilli(add),
          }));
          const before = statusOfLines(lines);
          const from = before === "received" ? "partially_received" : before;
          const result = receive(from, lines, receipts);
          if (!result.ok) {
            expect(["over_receipt", "nothing_received"]).toContain(result.code);
            return;
          }
          result.lines.forEach((l, i) => {
            expect(toMilli(l.received)).toBeLessThanOrEqual(toMilli(lines[i]!.quantity));
            expect(toMilli(l.received)).toBeGreaterThanOrEqual(toMilli(lines[i]!.received));
          });
          expect(result.status).toBe(
            statusOfLines(result.lines.map((l, i) => line(l.id, lines[i]!.quantity, l.received))),
          );
          expect(result.status).not.toBe("ordered");
        },
      ),
    );
  });
});

describe("canCancel", () => {
  it("allows a request until goods arrive", () => {
    expect(canCancel("new")).toBe(true);
    expect(canCancel("ordered")).toBe(true);
    expect(canCancel("partially_received")).toBe(false);
    expect(canCancel("received")).toBe(false);
    expect(canCancel("cancelled")).toBe(false);
  });
});
