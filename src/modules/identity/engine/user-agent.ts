/**
 * A short device name from a User-Agent header, for the user page's list of
 * sessions ("Chrome, Windows"). Pure and deliberately small: it names the
 * browsers and systems the office uses and says nothing it can't tell.
 * Display only; never used for decisions.
 */
export interface DeviceName {
  browser: string | null;
  os: string | null;
}

// Order matters: Edge, Opera and the in-app browsers also say "Chrome", and
// Chrome also says "Safari".
const BROWSERS: readonly [RegExp, string][] = [
  [/Telegram/i, "Telegram"],
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/YaBrowser\//, "Yandex"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

function first(table: readonly [RegExp, string][], ua: string): string | null {
  return table.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
}

export function deviceName(userAgent: string | null | undefined): DeviceName {
  const ua = userAgent ?? "";
  return { browser: first(BROWSERS, ua), os: first(SYSTEMS, ua) };
}
