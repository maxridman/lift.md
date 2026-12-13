/**
 * Runs once when the Next.js server starts (not during `next build`). The
 * environment is checked here so a misconfigured deployment, for example
 * APP_ENV=production with the Mailpit SMTP URL, fails its start instead of
 * its first request (Phase 5, docs/DEPLOYMENT.md section 4). The worker
 * checks the same rules in src/worker/main.ts.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { serverEnv } = await import("@/platform/env");
  serverEnv();
}
