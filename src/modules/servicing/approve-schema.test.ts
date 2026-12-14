import { describe, expect, it } from "vitest";

import { approveSparePartSchema } from "./schemas";

const ID = "0193f1c2-0000-7000-8000-0000000000b1";
const url = (referenceUrl: unknown) =>
  approveSparePartSchema.safeParse({ sparePartId: ID, referenceUrl });

describe("approveSparePartSchema referenceUrl (CRM revision 1, remark 2)", () => {
  it("stores the link as the browser reads it, so the database check holds", () => {
    expect(url("  HTTPS://Shop.example/part  ").data?.referenceUrl).toBe(
      "https://shop.example/part",
    );
    expect(url("").data?.referenceUrl).toBeNull();
    expect(url(null).data?.referenceUrl).toBeNull();
  });

  it("refuses other schemes, credentials in the link and very long links", () => {
    expect(url("javascript:alert(1)").success).toBe(false);
    expect(url("ftp://shop.example/x").success).toBe(false);
    expect(url("https://user:pass@shop.example/").success).toBe(false);
    expect(url(`https://shop.example/${"a".repeat(500)}`).success).toBe(false);
  });
});
