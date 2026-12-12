import { ZodError } from "zod";

/**
 * RFC 9457 problem details with stable `code` values (docs/API.md section 3).
 * Codes are translated in the UI (`problems.<code>`), so `title` is the code
 * itself and no English prose leaves the server. Unknown errors become a bare
 * 500 `internal`: their message may hold hosts, SQL or secrets.
 */
export interface FieldError {
  path: string;
  code: string;
}

export interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  requestId: string;
  instance?: string;
  detail?: string;
  errors?: FieldError[];
}

const CODE = /^[a-z][a-z0-9_]*$/;
const PROBLEM_BASE = "https://ops.lift.md/problems/";

export class DomainError extends Error {
  readonly code: string;
  readonly status: number;
  readonly errors: FieldError[] | undefined;

  constructor(options: { code: string; status: number; errors?: FieldError[]; message?: string }) {
    if (!CODE.test(options.code))
      throw new Error(`problem code must be snake_case: ${options.code}`);
    if (options.status < 400 || options.status > 599) {
      throw new Error(`problem status must be 4xx or 5xx: ${options.status}`);
    }
    super(options.message ?? options.code);
    this.name = new.target.name;
    this.code = options.code;
    this.status = options.status;
    this.errors = options.errors;
  }
}

export class Unauthenticated extends DomainError {
  constructor() {
    super({ code: "unauthenticated", status: 401 });
  }
}

/** The permission is kept for logs only; the problem never names it. */
export class Forbidden extends DomainError {
  readonly permission: string | undefined;
  constructor(permission?: string) {
    super({ code: "forbidden", status: 403 });
    this.permission = permission;
  }
}

/** Also returned for ids the caller may not see, so existence is never revealed. */
export class NotFound extends DomainError {
  constructor() {
    super({ code: "not_found", status: 404 });
  }
}

export class Conflict extends DomainError {
  constructor(code = "conflict", errors?: FieldError[]) {
    super({ code, status: 409, errors });
  }
}

/** The billing month is closed (ADR-025): reopen it before changing what it billed. */
export class PeriodLocked extends DomainError {
  constructor() {
    super({ code: "period_locked", status: 409 });
  }
}

/** Validation a Zod schema can't express (checksums, cross-row rules). */
export class ValidationFailed extends DomainError {
  constructor(errors: FieldError[]) {
    super({ code: "validation", status: 422, errors });
  }
}

export class RateLimited extends DomainError {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super({ code: "rate_limited", status: 429 });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function build(
  code: string,
  status: number,
  context: { requestId: string; instance?: string },
  errors?: FieldError[],
): Problem {
  return {
    type: PROBLEM_BASE + code.replaceAll("_", "-"),
    title: code,
    status,
    code,
    requestId: context.requestId,
    ...(context.instance ? { instance: context.instance } : {}),
    ...(errors && errors.length > 0 ? { errors } : {}),
  };
}

function zodErrors(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    // A custom message is a code by convention (`to_after_from`); built-in
    // issues keep Zod's own stable code.
    code: issue.code === "custom" && CODE.test(issue.message) ? issue.message : issue.code,
  }));
}

export function problemFromError(
  error: unknown,
  context: { requestId: string; instance?: string },
): Problem {
  if (error instanceof ZodError) return build("validation", 422, context, zodErrors(error));
  if (error instanceof DomainError) return build(error.code, error.status, context, error.errors);
  return build("internal", 500, context);
}
