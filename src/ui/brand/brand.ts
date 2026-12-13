/** Product identity (ADR-031). Replace here when Max provides final branding. */
export const brand = {
  appName: "lift.md",
  productName: "lift.md Operations",
  /**
   * Colours for places CSS can't reach: the web app manifest and the phone's
   * status bar (ADR-066). Keep equal to --brand-steel and --bg in brand.css and tokens.css.
   */
  chromeHex: "#2b2f36",
  pageHex: "#ececea",
} as const;
