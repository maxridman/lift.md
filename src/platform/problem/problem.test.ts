import { z } from "zod";

import {
  Conflict,
  DomainError,
  Forbidden,
  NotFound,
  problemFromError,
  RateLimited,
  Unauthenticated,
  ValidationFailed,
} from "./problem";

const requestId = "0193f1c2-0000-7000-8000-000000000001";

describe("problemFromError", () => {
  it("maps a Zod error to 422 validation with a path and a stable code per issue", () => {
    const schema = z.object({
      name: z.string().min(1),
      lifts: z.array(z.object({ stops: z.int() })),
    });
    const parsed = schema.safeParse({ name: "", lifts: [{ stops: 1.5 }] });
    const problem = problemFromError(parsed.error, { requestId });
    expect(problem).toMatchObject({
      status: 422,
      code: "validation",
      requestId,
      type: "https://ops.lift.md/problems/validation",
    });
    expect(problem.errors).toEqual([
      { path: "name", code: "too_small" },
      { path: "lifts.0.stops", code: "invalid_type" },
    ]);
  });

  it("keeps a refine message as the field code (messages are codes, not prose)", () => {
    const schema = z
      .object({ from: z.string(), to: z.string() })
      .refine((v) => v.to > v.from, { path: ["to"], message: "to_after_from" });
    const parsed = schema.safeParse({ from: "2027-03-02", to: "2027-03-01" });
    expect(problemFromError(parsed.error, { requestId }).errors).toEqual([
      { path: "to", code: "to_after_from" },
    ]);
  });

  it("maps Unauthenticated to 401, Forbidden to 403 and NotFound to 404", () => {
    expect(problemFromError(new Unauthenticated(), { requestId })).toMatchObject({
      status: 401,
      code: "unauthenticated",
    });
    expect(problemFromError(new Forbidden("billing.read"), { requestId })).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    expect(problemFromError(new NotFound(), { requestId })).toMatchObject({
      status: 404,
      code: "not_found",
    });
  });

  it("never reveals which permission was missing", () => {
    const problem = problemFromError(new Forbidden("identity.user.manage"), { requestId });
    expect(JSON.stringify(problem)).not.toContain("identity.user.manage");
  });

  it("maps a domain error subclass with its own code, status and field errors", () => {
    class PeriodLocked extends DomainError {
      constructor() {
        super({
          code: "period_locked",
          status: 409,
          errors: [{ path: "from", code: "in_locked_period" }],
        });
      }
    }
    expect(
      problemFromError(new PeriodLocked(), { requestId, instance: "/api/v1/idle-periods" }),
    ).toEqual({
      type: "https://ops.lift.md/problems/period-locked",
      title: "period_locked",
      status: 409,
      code: "period_locked",
      requestId,
      instance: "/api/v1/idle-periods",
      errors: [{ path: "from", code: "in_locked_period" }],
    });
    expect(problemFromError(new Conflict(), { requestId }).status).toBe(409);
    const limited = new RateLimited(30);
    expect(limited.retryAfterSeconds).toBe(30);
    expect(problemFromError(limited, { requestId })).toMatchObject({
      status: 429,
      code: "rate_limited",
    });
    expect(
      problemFromError(new ValidationFailed([{ path: "iban", code: "checksum" }]), { requestId }),
    ).toMatchObject({
      status: 422,
      code: "validation",
      errors: [{ path: "iban", code: "checksum" }],
    });
  });

  it("maps anything else to 500 internal with no detail", () => {
    const leaky = new Error("password authentication failed for user lift_owner at 10.0.0.5");
    expect(problemFromError(leaky, { requestId })).toEqual({
      type: "https://ops.lift.md/problems/internal",
      title: "internal",
      status: 500,
      code: "internal",
      requestId,
    });
    expect(problemFromError("a thrown string", { requestId }).status).toBe(500);
    expect(problemFromError(undefined, { requestId }).status).toBe(500);
  });

  it("refuses codes that are not snake_case and statuses that are not errors", () => {
    expect(() => new DomainError({ code: "Bad Code", status: 409 })).toThrow();
    expect(() => new DomainError({ code: "ok_code", status: 200 })).toThrow();
  });
});
