import { afterEach, describe, expect, it, vi } from "vitest";

import { PositionError, phonePosition } from "./position";
import type { TelegramLocationData, TelegramWebApp } from "./telegram";

/** Runs in jsdom (.tsx) so `window` exists for the Telegram path. */
function browserGeolocation(
  outcome: { coords: { latitude: number; longitude: number; accuracy: number } } | { code: number },
) {
  const geolocation = {
    getCurrentPosition: vi.fn(
      (ok: PositionCallback, fail: PositionErrorCallback, options: PositionOptions) => {
        expect(options).toMatchObject({ enableHighAccuracy: true });
        if ("coords" in outcome) ok(outcome as unknown as GeolocationPosition);
        else
          fail({
            code: outcome.code,
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
          } as GeolocationPositionError);
      },
    ),
  };
  vi.stubGlobal("navigator", { ...navigator, geolocation });
  return geolocation;
}

function telegram(data: TelegramLocationData | null, granted = true) {
  const manager = {
    isInited: false,
    isLocationAvailable: true,
    isAccessRequested: true,
    isAccessGranted: granted,
    init: vi.fn((cb?: () => void) => {
      manager.isInited = true;
      cb?.();
    }),
    getLocation: vi.fn((cb: (d: TelegramLocationData | null) => void) => cb(data)),
    openSettings: vi.fn(),
  };
  window.Telegram = {
    WebApp: { isVersionAtLeast: () => true, LocationManager: manager } as unknown as TelegramWebApp,
  };
  window.sessionStorage.setItem("lift.telegram", "1");
  return manager;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete window.Telegram;
  window.sessionStorage.clear();
});

describe("phonePosition", () => {
  it("asks the browser for a precise fix and rounds the accuracy", async () => {
    browserGeolocation({ coords: { latitude: 47.0245, longitude: 28.8323, accuracy: 12.6 } });
    await expect(phonePosition()).resolves.toEqual({ lat: 47.0245, lon: 28.8323, accuracyM: 13 });
  });

  it("names a refusal, a missing fix and a timeout", async () => {
    browserGeolocation({ code: 1 });
    await expect(phonePosition()).rejects.toMatchObject({ problem: "denied" });
    browserGeolocation({ code: 3 });
    await expect(phonePosition()).rejects.toMatchObject({ problem: "timeout" });
    browserGeolocation({ code: 2 });
    await expect(phonePosition()).rejects.toBeInstanceOf(PositionError);
  });

  it("uses Telegram's LocationManager inside the Mini App, not the browser", async () => {
    const browser = browserGeolocation({ code: 1 });
    const manager = telegram({ latitude: 47.01, longitude: 28.86, horizontal_accuracy: 8 });
    await expect(phonePosition()).resolves.toEqual({ lat: 47.01, lon: 28.86, accuracyM: 8 });
    expect(manager.init).toHaveBeenCalledOnce();
    expect(browser.getCurrentPosition).not.toHaveBeenCalled();
  });

  it("reports a Telegram refusal as denied", async () => {
    telegram(null, false);
    await expect(phonePosition()).rejects.toMatchObject({ problem: "denied" });
  });

  it("gives up when Telegram never answers", async () => {
    vi.useFakeTimers();
    try {
      const manager = telegram(null);
      manager.getLocation.mockImplementation(() => undefined);
      const asked = phonePosition();
      const outcome = expect(asked).rejects.toMatchObject({ problem: "timeout" });
      await vi.advanceTimersByTimeAsync(20_000);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });
});
