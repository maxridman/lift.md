import { describe, expect, it } from "vitest";

import { isBotUsername, mentionsIn } from "./mentions";

const mention = (text: string, word: string) => ({
  type: "mention",
  offset: text.indexOf(word),
  length: word.length,
});

describe("mentionsIn", () => {
  it("reads @username mentions and takes them out of the words", () => {
    const text = "@Ion_Popescu schimbați contactorul L-000123";
    expect(mentionsIn(text, [mention(text, "@Ion_Popescu")])).toEqual({
      usernames: ["ion_popescu"],
      userIds: [],
      rest: "schimbați contactorul L-000123",
    });
  });

  it("reads several people once each, and text mentions by user id", () => {
    const text = "@vasile_m и Иван, @vasile_m посмотрите лифт";
    const ivan = {
      type: "text_mention",
      offset: text.indexOf("Иван"),
      length: 4,
      user: { id: 42, is_bot: false },
    };
    const second = { type: "mention", offset: text.lastIndexOf("@vasile_m"), length: 9 };
    const result = mentionsIn(text, [second, ivan, mention(text, "@vasile_m")]);
    expect(result.usernames).toEqual(["vasile_m"]);
    expect(result.userIds).toEqual([42]);
    expect(result.rest).toBe("и , посмотрите лифт");
  });

  it("skips bots, entities outside the text and other entity types", () => {
    const text = "@liftmd_service_bot /help https://lift.md";
    const result = mentionsIn(text, [
      mention(text, "@liftmd_service_bot"),
      { type: "url", offset: text.indexOf("https"), length: 15 },
      { type: "mention", offset: 30, length: 50 },
      { type: "text_mention", offset: 0, length: 3, user: { id: 7, is_bot: true } },
    ]);
    expect(result.usernames).toEqual([]);
    expect(result.userIds).toEqual([]);
  });

  it("counts offsets in UTF-16 units, like Telegram (emoji before the mention)", () => {
    const text = "🔧 @ion_tehnic vezi ușa";
    expect(mentionsIn(text, [{ type: "mention", offset: 3, length: 11 }])).toMatchObject({
      usernames: ["ion_tehnic"],
      rest: "🔧 vezi ușa",
    });
  });

  it("gives empty words for a caption that is only a mention", () => {
    const text = "@ion_tehnic";
    expect(mentionsIn(text, [mention(text, text)]).rest).toBe("");
  });

  it("knows bot usernames", () => {
    expect(isBotUsername("liftmd_service_bot")).toBe(true);
    expect(isBotUsername("ion_popescu")).toBe(false);
  });
});
