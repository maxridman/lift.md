import type { BrowserContext } from "@playwright/test";

export const SCREENS = [
  "/ui-preview/screens/dashboard",
  "/ui-preview/screens/elevators",
  "/ui-preview/screens/elevators/el-0004",
  "/ui-preview/screens/clients",
  "/ui-preview/screens/clients/cl-018",
  "/ui-preview/screens/servicing",
  "/ui-preview/screens/finance",
  "/ui-preview/screens/forms",
  "/ui-preview",
] as const;

/** Dev-preview role cookie (src/dev/preview/roles.ts). */
export async function asRole(context: BrowserContext, role: string, baseURL: string) {
  await context.addCookies([{ name: "preview-role", value: role, url: baseURL }]);
}
