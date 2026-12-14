/** Product identity (ADR-031). Replace here when Max provides final branding. */
export const brand = {
  appName: "lift.md",
  productName: "lift.md Operations",
  /** The browser tab and installed-app name (Max, 2026-12-14). */
  tabName: "LIFT.md CRM",
  /**
   * Colours for places CSS can't reach: the web app manifest and the phone's
   * status bar (ADR-066). Keep equal to --brand-steel and --bg in brand.css and tokens.css.
   */
  chromeHex: "#2b2f36",
  pageHex: "#ececea",
} as const;
