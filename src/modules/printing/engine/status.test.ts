import { describe, expect, it } from "vitest";

import { hostStatusReply, parseHostStatus } from "./status";

const reply = (errors: string) =>
  `\u0002  PRINTER STATUS\r\n   ERRORS:         ${errors}\r\n   WARNINGS:       0 00000000 00000000\r\n\u0003`;

describe("parseHostStatus (~HQES)", () => {
  it("reads a printer with no errors as ready", () => {
    expect(parseHostStatus(reply("0 00000000 00000000"))).toEqual({ ready: true, errors: [] });
  });

  it("names paper out, ribbon out and head open from the error bits", () => {
    expect(parseHostStatus(reply("1 00000000 00000001"))).toEqual({
      ready: false,
      errors: ["paper_out"],
    });
    expect(parseHostStatus(reply("1 00000000 00000006"))).toEqual({
      ready: false,
      errors: ["ribbon_out", "head_open"],
    });
  });

  it("calls any other error bit a printer error, once", () => {
    expect(parseHostStatus(reply("1 00000000 000000f0"))).toEqual({
      ready: false,
      errors: ["printer_error"],
    });
    expect(parseHostStatus(reply("1 00000002 00000000"))).toEqual({
      ready: false,
      errors: ["printer_error"],
    });
  });

  it("returns null until a whole reply has arrived, or for anything else", () => {
    expect(parseHostStatus("\u0002  PRINTER STATUS\r\n   ERRORS:  ")).toBeNull();
    expect(parseHostStatus("hello")).toBeNull();
  });

  it("round-trips the replies the demo printer sends", () => {
    expect(parseHostStatus(hostStatusReply("ready"))).toEqual({ ready: true, errors: [] });
    expect(parseHostStatus(hostStatusReply("paper_out"))).toEqual({
      ready: false,
      errors: ["paper_out"],
    });
    expect(parseHostStatus(hostStatusReply("ribbon_out"))!.errors).toEqual(["ribbon_out"]);
    expect(parseHostStatus(hostStatusReply("head_open"))!.errors).toEqual(["head_open"]);
  });
});
