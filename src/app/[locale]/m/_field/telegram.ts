/**
 * The Telegram Mini App bridge on the client (ADR-066). Telegram's own
 * `telegram-web-app.js` is loaded only inside Telegram: on /tg, and on the
 * field pages once /tg has marked this tab. Its launch data never leaves the
 * page except in the sign-in POST.
 */
export interface TelegramWebApp {
  initData: string;
  version: string;
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  setHeaderColor?(color: string): void;
  BackButton: {
    show(): void;
    hide(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
  showScanQrPopup(params: { text?: string }, callback: (text: string) => boolean | void): void;
  closeScanQrPopup(): void;
  /** Bot API 8.0+: the phone's location through Telegram's own permission (ADR-071). */
  LocationManager?: TelegramLocationManager;
}

/** Telegram's LocationManager (Bot API 8.0, core.telegram.org/bots/webapps#locationmanager). */
export interface TelegramLocationManager {
  isInited: boolean;
  isLocationAvailable: boolean;
  isAccessRequested: boolean;
  isAccessGranted: boolean;
  init(callback?: () => void): void;
  /** Null when the user refused or the location isn't available. */
  getLocation(callback: (data: TelegramLocationData | null) => void): void;
  openSettings(): void;
}

export interface TelegramLocationData {
  latitude: number;
  longitude: number;
  /** Metres, or null when unknown. */
  horizontal_accuracy: number | null;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const SCRIPT = "https://telegram.org/js/telegram-web-app.js";
const MARK = "lift.telegram";

/** True when this tab was opened as the Mini App (or /tg marked it). */
export function inTelegram(): boolean {
  if (typeof window === "undefined") return false;
  if (window.location.hash.includes("tgWebAppData=")) return true;
  try {
    return window.sessionStorage.getItem(MARK) === "1";
  } catch {
    return false;
  }
}

export function markTelegram(): void {
  try {
    window.sessionStorage.setItem(MARK, "1");
  } catch {
    // Private mode: the bridge just stays off on later pages.
  }
}

let loading: Promise<TelegramWebApp | null> | undefined;

/** Loads Telegram's script once; resolves with the WebApp object, or null after 5 seconds. */
export function loadTelegram(): Promise<TelegramWebApp | null> {
  if (window.Telegram?.WebApp) return Promise.resolve(window.Telegram.WebApp);
  loading ??= new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    const fail = () => {
      // Let a later call try again (a slow network, a retry button).
      loading = undefined;
      script.remove();
      resolve(null);
    };
    const timer = window.setTimeout(fail, 5000);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve(window.Telegram?.WebApp ?? null);
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      fail();
    };
    document.head.appendChild(script);
  });
  return loading;
}
