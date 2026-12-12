import type { RegisterDeps } from "../../src/modules/register";

/** Register deps for tests that don't exercise the month lock: every month is open. */
export const openPeriods: RegisterDeps = { periodLock: { isLockedFrom: async () => false } };
