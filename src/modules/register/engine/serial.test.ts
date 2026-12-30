import { describe, expect, it } from "vitest";

import { serialsIn } from "./serial";

describe("serial numbers in free text", () => {
  it("reads a whole number, with or without separators", () => {
    expect(serialsIn("447105")).toEqual(["447105"]);
    expect(serialsIn("447 105")).toEqual(["447105"]);
    expect(serialsIn("AB-123/45")).toEqual(["ab12345"]);
  });

  it("reads it among other words", () => {
    expect(serialsIn("лифт 447105, скрипит")).toContain("447105");
  });

  it("leaves out short numbers and plain words", () => {
    expect(serialsIn("15")).toEqual([]);
    expect(serialsIn("Dacia")).toEqual([]);
    expect(serialsIn("")).toEqual([]);
  });
});
