/**
 * Browser calls to Better Auth's HTTP endpoints (its rate limiter and origin
 * check run there). Returns the status only: pages map it to a message.
 */
export type AuthResult = "ok" | "two_factor" | "invalid" | "rate_limited" | "failed";

export async function authPost(
  path: string,
  body: Record<string, string | boolean>,
): Promise<AuthResult> {
  try {
    const response = await fetch(`/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
    if (response.ok) {
      // A role with 2FA (ADR-068): no session yet, the emailed code comes next.
      const data = (await response.json().catch(() => null)) as {
        twoFactorRedirect?: boolean;
      } | null;
      return data?.twoFactorRedirect ? "two_factor" : "ok";
    }
    if (response.status === 429) return "rate_limited";
    if (response.status === 400 || response.status === 401) return "invalid";
    return "failed";
  } catch {
    return "failed";
  }
}

/**
 * The sign-in code step (ADR-068). A wrong code is "invalid" (401); an
 * expired code, one tried 5 times or a sign-in older than 10 minutes is
 * "expired" (400), and the user asks for a new code or starts again.
 */
export type CodeResult = "ok" | "invalid" | "expired" | "rate_limited" | "failed";

export async function verifyCode(code: string, trustDevice: boolean): Promise<CodeResult> {
  try {
    const response = await fetch("/api/auth/two-factor/verify-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, trustDevice }),
      credentials: "same-origin",
    });
    if (response.ok) return "ok";
    if (response.status === 429) return "rate_limited";
    if (response.status === 401) return "invalid";
    if (response.status === 400) return "expired";
    return "failed";
  } catch {
    return "failed";
  }
}
