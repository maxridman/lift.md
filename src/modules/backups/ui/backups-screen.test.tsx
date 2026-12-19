import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import { BackupsScreen } from "./backups-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/backups",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const key = "dev/db/2026-12-19/lift-2026-12-19-233000.dump.sealed";
const dump = { key, date: "2026-12-19", size: 2_048, takenAt: new Date("2026-12-19T23:31:00Z") };

describe("BackupsScreen", () => {
  afterEach(cleanup);

  it("shows last night's dump with a download link", () => {
    renderWithIntl(
      <BackupsScreen
        view={{
          configured: true,
          reachable: true,
          dumps: [dump],
          lastAt: dump.takenAt,
          stale: false,
        }}
      />,
    );
    expect(screen.getByText("Last night's backup is in the archive.")).toBeInTheDocument();
    // The table and its phone layout each render the link.
    for (const link of screen.getAllByRole("link", { name: /download/i })) {
      expect(link).toHaveAttribute(
        "href",
        `/api/v1/admin/backups/download?key=${encodeURIComponent(key)}`,
      );
    }
  });

  it("warns in red when last night's dump is missing", () => {
    renderWithIntl(
      <BackupsScreen
        view={{
          configured: true,
          reachable: true,
          dumps: [dump],
          lastAt: dump.takenAt,
          stale: true,
        }}
      />,
    );
    expect(screen.getByText(/No backup in the last 26 hours/)).toBeInTheDocument();
  });

  it("says when the archive is not connected or cannot be read", () => {
    renderWithIntl(<BackupsScreen view={{ configured: false }} />);
    expect(screen.getByText(/not connected/)).toBeInTheDocument();
    cleanup();
    renderWithIntl(<BackupsScreen view={{ configured: true, reachable: false }} />);
    expect(screen.getByText(/could not be read/)).toBeInTheDocument();
    expect(screen.getByText("No backups yet")).toBeInTheDocument();
  });
});
