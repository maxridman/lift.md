import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useLiveRefresh } from "./use-live-refresh";

const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));

function Page({ ms }: { ms?: number }) {
  useLiveRefresh(ms);
  return null;
}

let visibility: DocumentVisibilityState = "visible";

describe("useLiveRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("re-reads the page at its pace while visible", () => {
    render(<Page ms={10_000} />);
    act(() => vi.advanceTimersByTime(9_999));
    expect(refresh).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(20_001));
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("skips a hidden tab, and catches up once it is shown again", () => {
    render(<Page ms={10_000} />);
    visibility = "hidden";
    act(() => vi.advanceTimersByTime(30_000));
    expect(refresh).not.toHaveBeenCalled();
    visibility = "visible";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stops when the page closes", () => {
    const { unmount } = render(<Page />);
    unmount();
    act(() => vi.advanceTimersByTime(60_000));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(refresh).not.toHaveBeenCalled();
  });
});
