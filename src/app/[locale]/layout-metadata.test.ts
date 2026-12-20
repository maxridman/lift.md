import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
  setRequestLocale: () => undefined,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/ui/theme/theme-provider", () => ({ ThemeProvider: () => null }));
vi.mock("@/ui", () => ({ NewVersionNotice: () => null }));
vi.mock("../globals.css", () => ({}));

const { generateMetadata } = await import("./layout");

describe("app metadata (browser tab)", () => {
  it("names the tab LIFT.md CRM (Max, 2026-12-14)", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "ro" }) });
    expect(meta.title).toEqual({ default: "LIFT.md CRM", template: "%s · LIFT.md CRM" });
  });

  it("lists the tab icon next to the iPhone icon, so the tab shows no globe", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "ro" }) });
    const icons = meta.icons as { icon: { url: string }[]; apple: string };
    expect(icons.icon.map((i) => i.url)).toContain("/icon.svg");
    expect(icons.apple).toBe("/icons/apple-touch-icon.png");
  });
});
