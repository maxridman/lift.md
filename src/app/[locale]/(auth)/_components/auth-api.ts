/**
 * Browser calls to Better Auth's HTTP endpoints (its rate limiter and origin
 * check run there). Returns the status only: pages map it to a message.
 */
export type AuthResult = "ok" | "two_factor" | "invalid" | "rate_limited" | "failed";

export async function authPost(
  path: string,
  body: Record<string, string | boolean>,
  headers: Record<string, string> = {},
): Promise<AuthResult> {
  return (await authRequest(path, body, headers)).result;
}

/** Seconds until a rate-limited request may be tried again (Better Auth's `X-Retry-After`). */
function retryAfter(response: Response): number | undefined {
  const seconds = Number(response.headers.get("x-retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** Like `authPost`, plus when a rate-limited request may be tried again. */
export async function authRequest(
  path: string,
  body: Record<string, string | boolean>,
  headers: Record<string, string> = {},
): Promise<{ result: AuthResult; retryAfter?: number }> {
  try {
    const response = await fetch(`/api/auth${path}`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
    if (response.ok) {
      // A role with 2FA (ADR-068): no session yet, the emailed code comes next.
      const data = (await response.json().catch(() => null)) as {
        twoFactorRedirect?: boolean;
      } | null;
      return { result: data?.twoFactorRedirect ? "two_factor" : "ok" };
    }
    if (response.status === 429)
      return { result: "rate_limited", retryAfter: retryAfter(response) };
    if (response.status === 400 || response.status === 401) return { result: "invalid" };
    return { result: "failed" };
  } catch {
    return { result: "failed" };
  }
}

/** Where a sign-in code went, as the server says (masked), and whether SMS is a backup. */
export interface CodeSent {
  channel: "email" | "sms";
  to: string;
  smsBackup: boolean;
}

/**
 * Asks for a sign-in code: by email, or by SMS with `via: "sms"` ("No email
 * code?", Max 2026-12-14). `sent` says where it went when the server told.
 */
export async function requestCode(
  via?: "sms",
): Promise<{ result: AuthResult; retryAfter?: number; sent?: CodeSent }> {
  try {
    const response = await fetch(`/api/auth/two-factor/send-otp${via ? "?via=sms" : ""}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      credentials: "same-origin",
    });
    if (response.status === 429)
      return { result: "rate_limited", retryAfter: retryAfter(response) };
    if (!response.ok) return { result: response.status === 401 ? "invalid" : "failed" };
    const data = (await response.json().catch(() => null)) as Partial<CodeSent> | null;
    const sent =
      (data?.channel === "email" || data?.channel === "sms") && typeof data.to === "string"
        ? { channel: data.channel, to: data.to, smsBackup: data.smsBackup === true }
        : undefined;
    return { result: "ok", sent };
  } catch {
    return { result: "failed" };
  }
}

/**
 * The sign-in code step (ADR-068). A wrong code is "invalid" (401); an
 * expired code, one tried 5 times or a sign-in older than 10 minutes is
 * "expired" (400), and the user asks for a new code or starts again.
 */
export type CodeResult = "ok" | "invalid" | "expired" | "rate_limited" | "failed";

export async function verifyCode(
  code: string,
  trustDevice: boolean,
): Promise<{ result: CodeResult; retryAfter?: number }> {
  try {
    const response = await fetch("/api/auth/two-factor/verify-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, trustDevice }),
      credentials: "same-origin",
    });
    if (response.ok) return { result: "ok" };
    if (response.status === 429)
      return { result: "rate_limited", retryAfter: retryAfter(response) };
    if (response.status === 401) return { result: "invalid" };
    if (response.status === 400) return { result: "expired" };
    return { result: "failed" };
  } catch {
    return { result: "failed" };
  }
}
