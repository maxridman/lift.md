import { describe, expect, it } from "vitest";

import { checkMessages } from "./i18n-check";

describe("checkMessages", () => {
  it("passes when every locale has the same keys and placeholders", () => {
    const problems = checkMessages({
      ro: { a: { b: "Salut {name}" } },
      ru: { a: { b: "Привет {name}" } },
      en: { a: { b: "Hello {name}" } },
    });
    expect(problems).toEqual([]);
  });

  it("reports a key missing in one locale", () => {
    const problems = checkMessages({
      ro: { a: { b: "x", c: "y" } },
      ru: { a: { b: "x" } },
      en: { a: { b: "x", c: "y" } },
    });
    expect(problems).toEqual(["ru: missing key a.c"]);
  });

  it("reports an extra key in one locale", () => {
    const problems = checkMessages({
      ro: { a: "x" },
      ru: { a: "x" },
      en: { a: "x", z: "y" },
    });
    expect(problems).toEqual(["en: extra key z"]);
  });

  it("reports mismatched placeholders", () => {
    const problems = checkMessages({
      ro: { a: "{count} lifturi" },
      ru: { a: "{total} лифтов" },
      en: { a: "{count} elevators" },
    });
    expect(problems).toEqual(["ru: placeholders of a differ from ro ({total} vs {count})"]);
  });

  it("requires Russian plural messages to cover one, few, many and other", () => {
    const problems = checkMessages({
      ro: { a: "{n, plural, one {# lift} other {# lifturi}}" },
      ru: { a: "{n, plural, one {# лифт} other {# лифтов}}" },
      en: { a: "{n, plural, one {# elevator} other {# elevators}}" },
    });
    expect(problems).toEqual(["ru: plural in a lacks few, many"]);
  });

  it("accepts a complete Russian plural", () => {
    const problems = checkMessages({
      ro: { a: "{n, plural, one {# lift} other {# lifturi}}" },
      ru: { a: "{n, plural, one {# лифт} few {# лифта} many {# лифтов} other {# лифта}}" },
      en: { a: "{n, plural, one {# elevator} other {# elevators}}" },
    });
    expect(problems).toEqual([]);
  });
});
