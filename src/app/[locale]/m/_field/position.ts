import { inTelegram, loadTelegram, type TelegramLocationManager } from "./telegram";

/**
 * Where the phone is (ADR-071): inside the Telegram Mini App through
 * Telegram's LocationManager (Bot API 8.0+, Telegram asks the user), else
 * the browser's geolocation (the browser asks). Read only when the user taps
 * a button; never stored except as a building's pin the user chose to set.
 */
export interface PhonePosition {
  lat: number;
  lon: number;
  /** Metres; null when the phone doesn't say. */
  accuracyM: number | null;
}

/** Why no position: the user said no, the phone can't, or it took too long. */
export type PositionProblem = "denied" | "unavailable" | "timeout";

export class PositionError extends Error {
  constructor(readonly problem: PositionProblem) {
    super(`position ${problem}`);
  }
}

const TIMEOUT_MS = 20_000;

function rounded(accuracy: number | null | undefined): number | null {
  return typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy >= 0
    ? Math.min(100_000, Math.round(accuracy))
    : null;
}

function fromTelegram(manager: TelegramLocationManager): Promise<PhonePosition> {
  return new Promise((resolve, reject) => {
    const read = () => {
      if (!manager.isLocationAvailable) return reject(new PositionError("unavailable"));
      manager.getLocation((data) => {
        if (!data) {
          return reject(new PositionError(manager.isAccessGranted ? "unavailable" : "denied"));
        }
        resolve({
          lat: data.latitude,
          lon: data.longitude,
          accuracyM: rounded(data.horizontal_accuracy),
        });
      });
    };
    if (manager.isInited) read();
    else manager.init(read);
  });
}

function fromBrowser(geolocation: Geolocation): Promise<PhonePosition> {
  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          accuracyM: rounded(p.coords.accuracy),
        }),
      (error) =>
        reject(
          new PositionError(
            error.code === error.PERMISSION_DENIED
              ? "denied"
              : error.code === error.TIMEOUT
                ? "timeout"
                : "unavailable",
          ),
        ),
      { enableHighAccuracy: true, timeout: TIMEOUT_MS, maximumAge: 0 },
    );
  });
}

/** Telegram may never call back (a dismissed prompt); give up like the browser does. */
function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PositionError("timeout")), TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function phonePosition(): Promise<PhonePosition> {
  if (inTelegram()) {
    const app = await loadTelegram();
    if (app?.LocationManager && app.isVersionAtLeast("8.0")) {
      return withTimeout(fromTelegram(app.LocationManager));
    }
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    throw new PositionError("unavailable");
  }
  return fromBrowser(navigator.geolocation);
}
