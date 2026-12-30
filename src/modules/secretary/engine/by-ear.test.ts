import { describe, expect, it } from "vitest";

import { distance, findByEar, soundOf } from "./by-ear";

const CLIENTS = [
  "SRL „Lifteh”",
  "Asociația de Proprietari „Botanica-Est”",
  "Asociația de Proprietari „Botanica-Vest”",
  "SRL „Moldova Construct”",
  "SA „Dacia Invest Grup”",
  "SRL „Ciocana Nord”",
  "SRL „Vitality Med”",
  "Kaufland SRL",
].map((name) => ({ item: name, names: [name] }));

const who = (said: string) => {
  const { verdict, found } = findByEar(said, CLIENTS);
  return { verdict, first: found[0]?.item };
};

describe("findByEar", () => {
  it.each([
    ["Лифтех", "SRL „Lifteh”"],
    ["lift tech", "SRL „Lifteh”"],
    ["молдова конструкт", "SRL „Moldova Construct”"],
    ["Дачия инвест", "SA „Dacia Invest Grup”"],
    ["чокана норд", "SRL „Ciocana Nord”"],
    ["Виталити мед", "SRL „Vitality Med”"],
    ["кауфланд", "Kaufland SRL"],
    ["Ботаника Вест", "Asociația de Proprietari „Botanica-Vest”"],
  ])("finds %s", (said, name) => {
    expect(who(said)).toEqual({ verdict: "one", first: name });
  });

  it("asks again when two names fit", () => {
    const { verdict, found } = findByEar("Ботаника", CLIENTS);
    expect(verdict).toBe("several");
    expect(found.map((f) => f.item).sort()).toEqual([CLIENTS[1]!.item, CLIENTS[2]!.item].sort());
  });

  it("finds nothing for a name that isn't there, or for silence", () => {
    expect(who("Эйфель Тауэр").verdict).toBe("none");
    expect(who("").verdict).toBe("none");
  });

  it("never takes one house number for another", () => {
    const homes = ["str. Ștefan cel Mare 12", "str. Ștefan cel Mare 14"].map((a) => ({
      item: a,
      names: [a],
    }));
    expect(findByEar("Штефан чел Маре 14", homes)).toMatchObject({
      verdict: "one",
      found: [{ item: homes[1]!.item }],
    });
  });

  it.each([
    ["Alba Iulia 12", "bd. Alba Iulia 14"],
    ["Stefan cel Mare 12", "str. Ștefan cel Mare 120"],
    ["Mircea cel Batran 7", "bd. Mircea cel Bătrân 17"],
  ])("finds nothing for %s when only %s is there", (said, only) => {
    expect(findByEar(said, [{ item: 1, names: [only] }]).verdict).toBe("none");
  });

  it("stays quick on the whole register", () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({
      item: i,
      names: [`Asociația de Proprietari Botanica ${i}`, `str. Independenței ${i}, Chișinău`],
    }));
    const started = performance.now();
    findByEar("ассоциация Ботаника 777", many);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("helpers", () => {
  it("writes words as they sound", () => {
    expect(soundOf("tehno")).toBe(soundOf("tekhno"));
    expect(soundOf("007")).toBe("7");
  });
  it("counts the letters that differ", () => {
    expect(distance("lift", "lift")).toBe(0);
    expect(distance("lift", "left")).toBe(1);
    expect(distance("", "abc")).toBe(3);
  });
});
