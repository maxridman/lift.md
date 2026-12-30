import { describe, expect, it } from "vitest";

import { type PermissionMatrixRow, permissionSwitchAction } from "./permission-matrix";
import { filterPermissionSections } from "./permission-sections";

const row = (over: Partial<PermissionMatrixRow>): PermissionMatrixRow => ({
  code: "billing.read",
  label: "Vizualizarea facturării",
  sensitive: false,
  fromRole: false,
  effective: false,
  override: null,
  ...over,
});
const override = (effect: "grant" | "revoke", active = true) => ({
  effect,
  active,
  until: null,
  reason: null,
  by: null,
});

describe("permissionSwitchAction", () => {
  it("grants or revokes when only an individual setting gives the wanted answer", () => {
    expect(permissionSwitchAction(row({}))).toBe("grant");
    expect(permissionSwitchAction(row({ fromRole: true, effective: true }))).toBe("revoke");
  });

  it("goes back to the role when the role gives the wanted answer", () => {
    expect(permissionSwitchAction(row({ effective: true, override: override("grant") }))).toBe(
      "reset",
    );
    expect(permissionSwitchAction(row({ fromRole: true, override: override("revoke") }))).toBe(
      "reset",
    );
  });

  it("replaces a setting that would leave the switch where it is", () => {
    // Granted by hand, and the role gives it too: only a revoke turns it off.
    const both = row({ fromRole: true, effective: true, override: override("grant") });
    expect(permissionSwitchAction(both)).toBe("revoke");
    // Revoked by hand, and the role does not give it: only a grant turns it on.
    expect(permissionSwitchAction(row({ override: override("revoke") }))).toBe("grant");
    // An expired grant does nothing any more.
    expect(permissionSwitchAction(row({ override: override("grant", false) }))).toBe("grant");
  });
});

describe("filterPermissionSections", () => {
  const sections = [
    {
      id: "finance",
      label: "Finanțe",
      hint: "",
      subsections: [
        { id: "a", label: "Acte", rows: [row({ sensitive: true })] },
        { id: "b", label: "Bancă", rows: [row({ code: "bank.read", label: "Extrase" })] },
      ],
    },
  ];
  const codes = (query: string, filter: Parameters<typeof filterPermissionSections>[2] = "all") =>
    filterPermissionSections(sections, query, filter).flatMap((s) =>
      s.subsections.flatMap((sub) => sub.rows.map((r) => r.code)),
    );

  it("matches every word without accents, in the name, the code or the section", () => {
    expect(codes("facturarii")).toEqual(["billing.read"]);
    expect(codes("bank")).toEqual(["bank.read"]);
    expect(codes("finante extrase")).toEqual(["bank.read"]);
    expect(codes("extrase facturarii")).toEqual([]);
  });

  it("combines the filter with the search", () => {
    expect(codes("", "sensitive")).toEqual(["billing.read"]);
    expect(codes("extrase", "sensitive")).toEqual([]);
    expect(codes("", "has")).toEqual([]);
    expect(codes("", "hasNot")).toHaveLength(2);
  });
});
