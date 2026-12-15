import { botLocale, botText, wordsLocale } from "./texts";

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

  it("reads each message's own language: Cyrillic is Russian, Latin is Romanian", () => {
    expect(wordsLocale("Лифт не работает на Дачия 5")).toBe("ru");
    expect(wordsLocale("Liftul nu funcționează, bd. Dacia 5")).toBe("ro");
    expect(wordsLocale("L-000123 стоит")).toBe("ru");
    // Russian typed in Latin letters, as technicians write it.
    expect(wordsLocale("lift ne rabotaet na Dacia 5")).toBe("ru");
    expect(wordsLocale("stoit lift, net sveta")).toBe("ru");
    // Too little to tell: the person's own language decides.
    expect(wordsLocale("L-000123")).toBeNull();
    expect(wordsLocale("ok")).toBeNull();
    expect(wordsLocale("")).toBeNull();
    // A link (a sticker) says nothing about the language.
    expect(wordsLocale("https://qr.lift.md/e/abcdefghijkl2345")).toBeNull();
    // A voice note's language when its words can't tell.
    expect(wordsLocale("", "rus")).toBe("ru");
    expect(wordsLocale("ok", "ro")).toBe("ro");
    expect(wordsLocale("Liftul stă", "ru")).toBe("ro");
  });
});
