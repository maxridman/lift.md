import {
  actionsFor,
  BREAKDOWN_ACTIONS,
  decodeAction,
  encodeAction,
  fitsTarget,
  isActionData,
  needsDetail,
  parsePart,
  proposalFor,
  saysNoLift,
  saysStopped,
  saysNoPower,
  saysRescue,
  stopReasonOf,
  visitLogKind,
} from "./actions";

const ID = "01936b2a-7c00-7000-8000-000000000001";

describe("quick action buttons", () => {
  it("offers lift actions on a lift, project actions on a project, none otherwise", () => {
    // CRM revision 2 T1 (Max 2026-12-15): four report buttons and Back in service.
    expect(actionsFor("elevator")).toEqual([
      "breakdown",
      "planned",
      "false_call",
      "other_problem",
      "back",
    ]);
    // Breakdown's follow-ups and earlier cards' buttons still work; rescue is never a button.
    for (const action of [...BREAKDOWN_ACTIONS, "visit"] as const) {
      expect(fitsTarget(action, "elevator")).toBe(true);
    }
    expect(fitsTarget("rescue", "elevator")).toBe(false);
    // Bot v2 (ADR-092, Max 2026-12-17): the installation group's three buttons.
    expect(actionsFor("project")).toEqual(["progress", "problem", "materials"]);
    expect(fitsTarget("problem", "elevator")).toBe(false);
    expect(proposalFor("problem", { detail: "lipsește cablul", at: new Date(0) })).toMatchObject({
      kind: "other",
      proposal: { button: "problem", summary: "lipsește cablul" },
    });
    expect(actionsFor("none")).toEqual([]);
    expect(fitsTarget("visit", "project")).toBe(false);
    expect(fitsTarget("materials", "project")).toBe(true);
  });

  it("round-trips button data within Telegram's 64 bytes", () => {
    for (const action of [
      ...actionsFor("elevator"),
      ...BREAKDOWN_ACTIONS,
      ...actionsFor("project"),
    ]) {
      const data = encodeAction(action, ID);
      expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64);
      expect(isActionData(data)).toBe(true);
      expect(decodeAction(data)).toEqual({ action, messageId: ID });
    }
  });

  it("refuses foreign or malformed data", () => {
    expect(decodeAction("t:0")).toBeNull();
    expect(decodeAction(`q:z:${ID}`)).toBeNull();
    expect(decodeAction("q:v:not-a-uuid")).toBeNull();
    expect(decodeAction(`q:v:${ID}x`)).toBeNull();
    expect(decodeAction(undefined)).toBeNull();
    expect(isActionData("t:o")).toBe(false);
  });

  it("asks a follow-up only where something is missing", () => {
    expect(needsDetail("visit")).toBe(false);
    expect(needsDetail("back")).toBe(false);
    expect(needsDetail("stopped")).toBe(true);
    expect(needsDetail("halted")).toBe(true);
    expect(needsDetail("part")).toBe(true);
    expect(needsDetail("progress")).toBe(true);
    expect(needsDetail("materials")).toBe(true);
    expect(needsDetail("other_problem")).toBe(true);
    expect(needsDetail("working")).toBe(true);
    expect(needsDetail("breakdown")).toBe(false);
    expect(needsDetail("planned")).toBe(false);
    expect(needsDetail("false_call")).toBe(false);
  });

  it("records planned maintenance, a false call and a rescue under their own log kinds", () => {
    const at = new Date("2026-12-15T10:00:00Z");
    for (const [action, kind] of [
      ["planned", "maintenance_visit"],
      ["false_call", "false_call"],
      ["rescue", "rescue"],
    ] as const) {
      const made = proposalFor(action, { detail: null, at });
      expect(made.kind).toBe("visit");
      expect(visitLogKind(made.proposal)).toBe(kind);
    }
    expect(visitLogKind({ button: "visit" })).toBe("maintenance_visit");
    expect(visitLogKind(null)).toBe("maintenance_visit");
    expect(proposalFor("working", { detail: "usa scartaie", at }).kind).toBe("other");
  });
});

describe("saysRescue (people freed from the lift)", () => {
  it("reads rescue calls in Romanian and Russian", () => {
    expect(saysRescue("Evacuare oameni, Dacia 5")).toBe(true);
    expect(saysRescue("usa defecta, am scos pasagerii")).toBe(true);
    expect(saysRescue("am scos oameni din cabina")).toBe(true);
    expect(saysRescue("persoane blocate în lift")).toBe(true);
    expect(saysRescue("Эвакуация, застряли люди")).toBe(true);
    expect(saysRescue("освободил пассажиров")).toBe(true);
    expect(saysRescue("люди застряли между этажами")).toBe(true);
  });

  it("is not fooled by a stuck door or a stopped lift", () => {
    expect(saysRescue("usa blocata")).toBe(false);
    expect(saysRescue("лифт застрял на 3 этаже")).toBe(false);
    expect(saysRescue("liftul nu merge")).toBe(false);
    expect(saysRescue("evacuat apa din put")).toBe(false);
    expect(saysRescue("nu sunt oameni blocati")).toBe(false);
    expect(saysRescue("fara persoane blocate, usa defecta")).toBe(false);
    expect(saysRescue("nu a fost nevoie de evacuare")).toBe(false);
    expect(saysRescue("людей не было, лифт стоит")).toBe(false);
    expect(saysRescue("никто не застрял")).toBe(false);
  });
});

describe("parsePart", () => {
  it.each([
    ["door contact 2 pcs", { part_name: "door contact", quantity: 2, unit: "pcs" }],
    ["contact ușă x2", { part_name: "contact ușă", quantity: 2, unit: null }],
    ["кнопка вызова 3 шт", { part_name: "кнопка вызова", quantity: 3, unit: "шт" }],
    ["cablu, 12,5 m", { part_name: "cablu", quantity: 12.5, unit: "m" }],
    ["rulment", { part_name: "rulment", quantity: null, unit: null }],
    ["  ulei   hidraulic  ", { part_name: "ulei hidraulic", quantity: null, unit: null }],
    ["5 buc", { part_name: "5 buc", quantity: null, unit: null }],
    ["placă KM-12", { part_name: "placă KM-12", quantity: null, unit: null }],
  ])("%s", (text, expected) => {
    expect(parsePart(text)).toEqual(expected);
  });
});

describe("proposalFor", () => {
  const at = new Date("2026-12-13T10:00:00Z");

  it("records the press time on instant actions", () => {
    expect(proposalFor("visit", { detail: null, at })).toEqual({
      kind: "visit",
      proposal: { button: "visit", at: "2026-12-13T10:00:00.000Z", summary: null },
    });
    expect(proposalFor("back", { detail: null, at }).kind).toBe("idle_end");
  });

  it("keeps the reason of a stop", () => {
    expect(proposalFor("stopped", { detail: " door motor burnt ", at })).toEqual({
      kind: "idle_start",
      proposal: {
        button: "stopped",
        at: "2026-12-13T10:00:00.000Z",
        summary: "door motor burnt",
        reason: "door motor burnt",
        stop_reason: "breakdown",
      },
    });
  });

  it("files a stop that is not a breakdown as no power or other (Max 2026-12-14)", () => {
    expect(proposalFor("halted", { detail: "nu este curent in bloc", at })).toMatchObject({
      kind: "idle_start",
      proposal: { button: "halted", reason: "nu este curent in bloc", stop_reason: "power_outage" },
    });
    expect(
      proposalFor("halted", { detail: "клиент попросил отключить", at }).proposal,
    ).toMatchObject({ stop_reason: "other" });
  });

  it("parses the part and cuts long details", () => {
    const part = proposalFor("materials", { detail: "anchor bolts 40 buc", at });
    expect(part.kind).toBe("part");
    expect(part.proposal).toMatchObject({ part_name: "anchor bolts", quantity: 40, unit: "buc" });
    const long = proposalFor("progress", { detail: "a".repeat(900), at });
    expect((long.proposal.summary as string).length).toBe(500);
  });
});

describe("stopReasonOf", () => {
  it("takes the technician's choice, else reads no power from the words, else a breakdown", () => {
    expect(stopReasonOf({ stop_reason: "other", reason: "fara curent" })).toBe("other");
    expect(stopReasonOf({ reason: "Nu e lumină în bloc" })).toBe("power_outage");
    expect(stopReasonOf({ summary: "нет света в доме" })).toBe("power_outage");
    expect(stopReasonOf({ reason: "contactor ars" })).toBe("breakdown");
    expect(stopReasonOf({ stop_reason: "nonsense" })).toBe("breakdown");
    expect(stopReasonOf(null)).toBe("breakdown");
    expect(stopReasonOf({ button: "stopped", reason: "fara curent, lift oprit" })).toBe(
      "breakdown",
    );
  });

  it("hears only an explicit power cut", () => {
    for (const cut of [
      "Nu este curent in bloc",
      "fără curent",
      "pană de curent",
      "нет света",
      "отключили электричество",
      "дом обесточен",
      "no power",
    ]) {
      expect(saysNoPower(cut)).toBe(true);
    }
    for (const not of [
      "revizie curentă",
      "motor electric ars",
      "luminile din cabină",
      "светофор",
      "токарный станок",
      "contactor ars",
    ]) {
      expect(saysNoPower(not)).toBe(false);
    }
  });
});

describe("saysStopped (how technicians write it, Max's group 2026-12-14)", () => {
  it.each([
    "Аэропорт, не работает лебедка",
    "Hotelul Berd's, liftul stationeaza",
    "Strada Ialoveni 136A, liftul staționează",
    "Lipcani 7 scara 2, nu functioneaza",
    "лифт стоит, сломался контактор",
    "Liftul stă, contactorul",
    "lift ne rabotaet",
  ])("hears a stop in %s", (text) => {
    expect(saysStopped(text)).toBe(true);
  });

  it.each([
    "L-000001 revizie",
    "Puskin 47/5 APM este in functie",
    "liftul eate in functie",
    "am reparat defectul, in functie",
    "de comandat opritor",
    "стоит заказать башмаки",
    "",
  ])("hears no stop in %s", (text) => {
    expect(saysStopped(text)).toBe(false);
  });
});

describe("saysNoLift (a report about no elevator, Max 2026-12-20)", () => {
  it.each([
    "Просто запчасть",
    "просто запчасть.",
    "запчасти",
    "без лифта",
    "Не лифт",
    "это деталь для склада",
    "на склад",
    "Nu e un lift",
    "fără lift",
    "doar piesă",
    "piesă de schimb",
    "pentru depozit",
    "no elevator",
    "just a spare part",
  ])("takes %j as no elevator", (text) => {
    expect(saysNoLift(text)).toBe(true);
  });

  it.each([
    "Ismail 15 нужна запчасть",
    "Dacia 40, piesă de schimb pentru ușă",
    "Только запчасть нужна на Ismail",
    "это запчасть для Dacia 5",
    "на складская 12",
    "in depozit 3",
    "no lift power",
    "не лифтёр",
    "Cuza Vodă 9",
    "лифт стоит",
    "",
    `без лифта ${"x".repeat(80)}`,
  ])("does not take %j", (text) => {
    expect(saysNoLift(text)).toBe(false);
  });
});
