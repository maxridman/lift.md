import { act, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import messages from "../../../../messages/en.json";
import type { ActEditInput } from "../act-edits";
import type { ActView } from "../service/act-edits";
import type { ActEntry } from "./use-act-edits";
import { type ActColumn, type ActStage, useActSort } from "./use-act-sort";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const view = (id: string, number: string, netBani: string, idleDays = 0): ActView => ({
  statementId: id,
  contractId: `c-${id}`,
  clientId: id,
  act: {
    number,
    validUntil: null,
    quarterly: false,
    units: [
      {
        contractUnitId: `u-${id}`,
        elevatorId: `e-${id}`,
        code: `L-${id}`,
        buildingId: `b-${id}`,
        buildingType: id === "x" ? "residential" : "commercial",
        address: "",
      } as never,
    ],
    stops: [],
    netBani,
    totalBani: netBani,
  },
  lines: [{ contractUnitId: `u-${id}`, netBani, idleDays }],
  needsRegeneration: false,
  checked: false,
  correction: false,
  address: "",
  set: null,
});
const entry = (edits: ActEditInput[] = []) => ({ edits, set: null }) as unknown as ActEntry;
const stages: Record<string, ActStage> = { x: "sent", y: "unchecked", z: "edited" };
const acts = [view("x", "10", "500", 3), view("y", "9", "10000"), view("z", "8", "2000", 1)];
const clients = { x: "Beta", y: "Beta", z: "Alfa" };

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={messages} timeZone="Europe/Chisinau">
    {children}
  </NextIntlClientProvider>
);
const start = () =>
  renderHook(
    (over: { acts: ActView[]; entries: Record<string, ActEntry> }) =>
      useActSort({ ...over, clients, month: "2026-12", stateOf: (id) => stages[id] ?? "all" }),
    {
      wrapper,
      initialProps: {
        acts,
        entries: { x: entry(), y: entry(), z: entry() } as Record<string, ActEntry>,
      },
    },
  );

describe("sorting the act grid", () => {
  it.each<[ActColumn, string]>([
    ["act", "zyx"],
    ["number", "zyx"],
    ["type", "yzx"],
    ["elevators", "xyz"],
    ["stops", "yzx"],
    ["amount", "xzy"],
    ["status", "yzx"],
  ])("sorts by %s", (column, expected) => {
    const { result } = start();
    act(() => result.current.by(column).onClick());
    expect(result.current.inOrder.map((a) => a.statementId).join("")).toBe(expected);
    expect(result.current.by(column).direction).toBe("ascending");
  });

  it("keeps the order while an act changes, and puts a new act last", () => {
    const { result, rerender } = start();
    act(() => result.current.by("amount").onClick());
    const changed = [view("x", "10", "99999"), acts[1]!, acts[2]!];
    rerender({
      acts: [view("n", "1", "1"), ...changed],
      entries: { n: entry(), x: entry(), y: entry(), z: entry() },
    });
    expect(result.current.inOrder.map((a) => a.statementId).join("")).toBe("xzyn");
    act(() => result.current.by("amount").onClick());
    expect(result.current.inOrder.map((a) => a.statementId).join("")).toBe("xyzn");
    act(() => result.current.by("amount").onClick());
    expect(result.current.inOrder.map((a) => a.statementId).join("")).toBe("nxyz");
  });
});
