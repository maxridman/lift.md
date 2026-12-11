export type HealthProbes = {
  database: () => Promise<boolean>;
};

export type HealthResult = {
  httpStatus: 200 | 503;
  body: { status: "ok" | "down" };
};

/**
 * Anonymous health check (docs/API.md): reveals only ok/down, never
 * configuration or error details. Object storage and queue probes join in M1.
 */
export async function checkHealth(probes: HealthProbes): Promise<HealthResult> {
  const databaseUp = await probes.database().catch(() => false);
  return databaseUp
    ? { httpStatus: 200, body: { status: "ok" } }
    : { httpStatus: 503, body: { status: "down" } };
}
