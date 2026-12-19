import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import { AUDIT_MODULES } from "../service/audit";
import { AuditScreen, type AuditRowView } from "./audit-screen";
import { entityHref } from "./audit-table";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/audit",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const CLIENT = "0194f1c2-0000-7000-8000-000000000001";

const row = (over: Partial<AuditRowView> = {}): AuditRowView => ({
  id: "1",
  actorType: "user",
  at: "2026-12-19T18:32:00.000Z",
  by: "Max Ridman",
  onBehalfOf: null,
  action: "backups.dump.downloaded",
  entityType: "backup_dump",
  entityId: "lift/db/2026-12-19/lift-2026-12-19-203000.dump.sealed",
  reason: null,
  ...over,
});

describe("AuditScreen", () => {
  it("shows who did what, with a link to the object when it has a page", () => {
    renderWithIntl(
      <AuditScreen
        modules={AUDIT_MODULES}
        people={[{ value: "system", label: "System" }]}
        page={{
          items: [
            row(),
            row({
              id: "2",
              by: null,
              actorType: "system",
              action: "register.client.update",
              entityType: "client",
              entityId: CLIENT,
              reason: "New address",
            }),
            row({ id: "3", by: null, action: "x.unknown_action", entityType: "odd_thing" }),
            row({ id: "4", by: "Ion Rusu", actorType: "telegram" }),
          ],
          nextCursor: null,
        }}
      />,
    );
    expect(screen.getAllByText("Max Ridman").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Backup downloaded").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Database backup").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Client" })[0]).toHaveAttribute(
      "href",
      `/register/clients/${CLIENT}`,
    );
    expect(screen.getAllByText("New address").length).toBeGreaterThan(0);
    // Unknown actions and objects show their codes; no person means the system.
    expect(screen.getAllByText("x.unknown_action").length).toBeGreaterThan(0);
    expect(screen.getAllByText("odd_thing").length).toBeGreaterThan(0);
    expect(screen.getAllByText("System").length).toBeGreaterThan(0);
    // A person whose name is no longer found is never shown as the system.
    expect(screen.getAllByText("Former user").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ion Rusu (Telegram)").length).toBeGreaterThan(0);
  });

  it("explains an empty result", () => {
    renderWithIntl(
      <AuditScreen modules={AUDIT_MODULES} people={[]} page={{ items: [], nextCursor: null }} />,
    );
    expect(screen.getByText("No entries match")).toBeInTheDocument();
  });

  it("links only known object types with a real id", () => {
    expect(entityHref("elevator", CLIENT)).toBe(`/register/elevators/${CLIENT}`);
    expect(entityHref("elevator", "../admin")).toBeNull();
    expect(entityHref("backup_dump", CLIENT)).toBeNull();
    expect(entityHref("__proto__", CLIENT)).toBeNull();
  });
});
