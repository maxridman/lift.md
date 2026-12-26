/** The URL parameter that keeps the Help tab open, so a help link can be shared. */
export const HELP_PARAM = "help";

/** Shows or hides the Help tab without loading the page again. */
export function setHelpTab(open: boolean): void {
  const url = new URL(window.location.href);
  if (open === (url.searchParams.get(HELP_PARAM) === "1")) return;
  if (open) url.searchParams.set(HELP_PARAM, "1");
  else url.searchParams.delete(HELP_PARAM);
  window.history.pushState(null, "", url);
}

export const closeHelpTab = () => setHelpTab(false);
