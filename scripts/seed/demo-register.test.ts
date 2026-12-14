import { insideMoldova } from "../../src/modules/register/engine/location";
import { checkIdno } from "../../src/platform/idno/idno";
import { BASE_CLIENTS, demoIdno, demoRegister, demoSheets } from "./demo-register";

describe("demo register", () => {
  it("is the same on every run and about today's volume", () => {
    const a = demoRegister();
    expect(demoRegister()).toEqual(a);
    expect(a.clients).toHaveLength(BASE_CLIENTS);
    expect(a.elevators.length).toBeGreaterThanOrEqual(550);
    expect(a.elevators.length).toBeLessThanOrEqual(800);
    expect(a.units).toHaveLength(a.elevators.length);
    expect(demoRegister(3).clients).toHaveLength(BASE_CLIENTS * 3);
  });

  it("uses only DEMO refs, unique keys and valid IDNOs", () => {
    const r = demoRegister(2);
    for (const sheet of [r.clients, r.buildings, r.elevators]) {
      const refs = sheet.map((row) => String(row.external_ref));
      expect(new Set(refs).size).toBe(refs.length);
      expect(refs.every((ref) => ref.startsWith("DEMO-"))).toBe(true);
    }
    expect(new Set(r.contracts.map((c) => c.number)).size).toBe(r.contracts.length);
    expect(r.clients.every((c) => checkIdno(String(c.idno)) === "ok")).toBe(true);
    expect(checkIdno(demoIdno(1))).toBe("ok");
  });

  it("refuses a scale outside 1 to 5", () => {
    expect(() => demoRegister(0)).toThrow();
    expect(() => demoRegister(1.5)).toThrow();
    expect(() => demoRegister(6)).toThrow();
  });

  it("lays rows out under the template headers", () => {
    const sheets = demoSheets(demoRegister());
    const clients = sheets.find((s) => s.name === "Clienti")!;
    expect(clients.rows[0]![clients.header.indexOf("external_ref")]).toBe("DEMO-C0001");
  });

  it("pins most buildings inside Moldova and leaves some for the address lookup (ADR-071)", () => {
    const { buildings } = demoRegister();
    const pinned = buildings.filter((b) => b.latitude !== undefined);
    expect(pinned.length).toBeGreaterThan(buildings.length * 0.7);
    expect(pinned.length).toBeLessThan(buildings.length);
    for (const b of pinned) {
      expect(insideMoldova(Number(b.latitude), Number(b.longitude))).toBe(true);
    }
  });
});
