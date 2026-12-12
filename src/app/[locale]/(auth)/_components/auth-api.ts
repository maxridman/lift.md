/**
 * Browser calls to Better Auth's HTTP endpoints (its rate limiter and origin
 * check run there). Returns the status only: pages map it to a message.
 */
export type AuthResult = "ok" | "invalid" | "rate_limited" | "failed";

export async function authPost(path: string, body: Record<string, string>): Promise<AuthResult> {
  try {
    const response = await fetch(`/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
    if (response.ok) return "ok";
    if (response.status === 429) return "rate_limited";
    if (response.status === 400 || response.status === 401) return "invalid";
    return "failed";
  } catch {
    return "failed";
  }
}
