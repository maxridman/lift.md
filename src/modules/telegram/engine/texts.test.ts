import { botLocale, botText } from "./texts";

describe("bot language", () => {
  it("prefers the CRM locale, then Telegram's language code, then Romanian", () => {
    expect(botLocale("ru", "ro")).toBe("ru");
    expect(botLocale(null, "ru-RU")).toBe("ru");
    expect(botLocale(undefined, "uk")).toBe("ru");
    expect(botLocale(null, "ro")).toBe("ro");
    expect(botLocale(null, "de")).toBe("ro");
    expect(botLocale(null, null)).toBe("ro");
  });

  it("uses a voice note's language when Telegram's says nothing useful", () => {
    expect(botLocale(null, "en", "ru")).toBe("ru");
    expect(botLocale(null, null, "ru")).toBe("ru");
    expect(botLocale(null, "ro", "ru")).toBe("ro");
    expect(botLocale("en", null, "ru")).toBe("en");
    expect(botLocale(null, "de", null)).toBe("ro");
  });

  it("renders texts in each language", () => {
    expect(botText("ro")("linked", { name: "Ion" })).toContain("Ion");
    expect(botText("ru")("help")).toContain("/mylifts");
  });
});
