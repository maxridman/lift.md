import { describe, expect, it } from "vitest";

import { createUserSchema, updateUserSchema } from "./schemas";

const base = { name: "Max Test", email: "max@lift.md", role: "admin" };

describe("user phone number", () => {
  it.each(["068822822", "68822822", "+373 68 822 822", "(068) 822-822"])(
    "stores %s as +37368822822",
    (phoneNumber) => {
      expect(createUserSchema.parse({ ...base, phoneNumber }).phoneNumber).toBe("+37368822822");
    },
  );

  it("keeps a foreign number with its country code", () => {
    expect(createUserSchema.parse({ ...base, phoneNumber: "+40 721 234 567" }).phoneNumber).toBe(
      "+40721234567",
    );
  });

  it("refuses a number that is neither Moldovan nor international", () => {
    const result = createUserSchema.safeParse({ ...base, phoneNumber: "12345" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("errors.phone");
  });

  it("clears the phone on edit when left empty", () => {
    const parsed = updateUserSchema.parse({
      userId: "00000000-0000-4000-8000-000000000001",
      name: "Max Test",
      phoneNumber: "",
      locale: "ru",
    });
    expect(parsed.phoneNumber).toBeNull();
  });
});
