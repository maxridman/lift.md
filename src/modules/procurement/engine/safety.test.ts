import { describe, expect, it } from "vitest";

import { normalizeCode, SAFETY_KINDS, safetyGap, suggestSafetyKind } from "./safety";

describe("suggestSafetyKind", () => {
  it.each([
    ["Landing door lock Selcom", "door_lock"],
    ["Zăvor ușă palier", "door_lock"],
    ["zavor usa", "door_lock"],
    ["Замок двери шахты", "door_lock"],
    ["Progressive safety gear", "safety_gear"],
    ["Paracăzătoare", "safety_gear"],
    ["Ловители кабины", "safety_gear"],
    ["Overspeed governor OL35", "overspeed_governor"],
    ["Limitator de viteză", "overspeed_governor"],
    ["Ограничитель скорости", "overspeed_governor"],
    ["Hydraulic buffer", "buffer"],
    ["Tampon hidraulic", "buffer"],
    ["Буфер полиуретановый", "buffer"],
    ["Rupture valve 1 1/2", "rupture_valve"],
    ["Клапан разрыва", "rupture_valve"],
    ["Safety relay board", "safety_circuit"],
    ["Плата цепи безопасности", "safety_circuit"],
    ["UCMP device", "uncontrolled_movement"],
    ["Rope gripper", "uncontrolled_movement"],
    ["Замок ДШ", "door_lock"],
    ["Замок ДК-1", "door_lock"],
    ["Замок этажной двери", "door_lock"],
    ["Замок кабины", "door_lock"],
    ["Doorlock", "door_lock"],
    ["Door-lock", "door_lock"],
    ["Lock for landing door", "door_lock"],
    ["Lock, landing door", "door_lock"],
    ["Încuietoarea ușii", "door_lock"],
    ["Încuietoare de ușă", "door_lock"],
    ["Safety-gear", "safety_gear"],
    ["Paracădere", "safety_gear"],
    ["Parașută cabină", "safety_gear"],
    ["Supapă paracădere", "rupture_valve"],
    ["Разрывной клапан", "rupture_valve"],
    ["Burst valve", "rupture_valve"],
    ["Гидробуфер", "buffer"],
    ["Буферное устройство", "buffer"],
    ["Tampoane", "buffer"],
    ["Unintended car movement protection", "uncontrolled_movement"],
    ["Ropebrake", "uncontrolled_movement"],
    ["Канатный тормоз", "uncontrolled_movement"],
    ["Releu siguranta", "safety_circuit"],
    ["Блок безопасности", "safety_circuit"],
    ["Контроллер безопасности", "safety_circuit"],
  ])("takes %s for %s", (name, kind) => {
    expect(suggestSafetyKind(name)).toBe(kind);
  });

  it.each([
    "Door board GCA26800KX1",
    "Contactor ușă",
    "Гидравлическое масло",
    "Landing door 800 mm",
    "Buton cabină",
    "Замок шкафа управления",
    "Buffered memory card",
  ])("leaves %s alone", (name) => {
    expect(suggestSafetyKind(name)).toBeNull();
  });
});

describe("safetyGap", () => {
  const line = (over: Partial<Parameters<typeof safetyGap>[0]> = {}) => ({
    name: "Door board",
    safetyKind: null,
    certificates: 0,
    ...over,
  });

  it("asks for an answer only when the name looks like a safety part", () => {
    expect(safetyGap(line())).toBeNull();
    expect(safetyGap(line({ name: "Rope gripper" }))).toBe("kind");
    expect(safetyGap(line({ name: "Rope gripper", certificates: 1 }))).toBe("kind");
    expect(safetyGap(line({ name: "Rope gripper", safetyKind: "none" }))).toBeNull();
  });

  it("asks for a certificate for every kind of safety part", () => {
    for (const safetyKind of SAFETY_KINDS.filter((k) => k !== "none")) {
      expect(safetyGap(line({ safetyKind }))).toBe("certificate");
      expect(safetyGap(line({ safetyKind, certificates: 1 }))).toBeNull();
    }
  });
});

describe("normalizeCode", () => {
  it("ignores spaces, dashes and letter case, and nothing else", () => {
    expect(normalizeCode(" gca-26800 kx1 ")).toBe("GCA26800KX1");
    expect(normalizeCode("gca\u00a026800\u202fkx1\ufeff")).toBe("GCA26800KX1");
    expect(normalizeCode("GCA26800KX10")).not.toBe(normalizeCode("GCA26800KX1"));
  });

  it("gives nothing for a code too short to identify a part", () => {
    expect(normalizeCode("A-1")).toBeNull();
    expect(normalizeCode(null)).toBeNull();
  });
});
