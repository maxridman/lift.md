import {
  actionsFor,
  decodeAction,
  encodeAction,
  fitsTarget,
  isActionData,
  needsDetail,
  parsePart,
  proposalFor,
  saysStopped,
  saysNoPower,
  stopReasonOf,
} from "./actions";

const ID = "01936b2a-7c00-7000-8000-000000000001";

describe("quick action buttons", () => {
  it("offers lift actions on a lift, project actions on a project, none otherwise", () => {
    expect(actionsFor("elevator")).toEqual(["visit", "stopped", "halted", "back", "part"]);
    expect(actionsFor("project")).toEqual(["progress", "materials"]);
    expect(actionsFor("none")).toEqual([]);
    expect(fitsTarget("visit", "project")).toBe(false);
    expect(fitsTarget("materials", "project")).toBe(true);
  });

  it("round-trips button data within Telegram's 64 bytes", () => {
    for (const action of [...actionsFor("elevator"), ...actionsFor("project")]) {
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
