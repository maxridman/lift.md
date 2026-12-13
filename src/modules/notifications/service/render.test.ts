import { renderAuthEmail } from "./render";

const link = "https://ops.lift.md/set-password?token=abc";

describe("renderAuthEmail", () => {
  it.each(["ro", "ru", "en"] as const)(
    "renders the set-password email in %s with the link",
    (locale) => {
      const mail = renderAuthEmail("identity.set_password", locale, { link, hours: 72 });
      expect(mail.subject.length).toBeGreaterThan(5);
      expect(mail.text).toContain(link);
      expect(mail.text).toContain("72");
    },
  );

  it("uses Russian plural forms", () => {
    const one = renderAuthEmail("identity.reset_password", "ru", { link, hours: 1 });
    const many = renderAuthEmail("identity.reset_password", "ru", { link, hours: 5 });
    expect(one.text).toContain("1 час.");
    expect(many.text).toContain("5 часов");
  });

  it("is plain text: markup in a value stays literal", () => {
    const mail = renderAuthEmail("identity.set_password", "en", {
      link: "https://ops.lift.md/x?<b>",
      hours: 1,
    });
    expect(mail.text).toContain("https://ops.lift.md/x?<b>");
    expect(mail.text).toContain("1 hour.");
  });

  it.each(["ro", "ru", "en"] as const)(
    "renders the sign-in code email in %s with the code and its lifetime",
    (locale) => {
      const mail = renderAuthEmail("identity.two_factor_code", locale, {
        code: "042517",
        minutes: 5,
      });
      expect(mail.subject.length).toBeGreaterThan(5);
      expect(mail.subject).not.toContain("042517");
      expect(mail.text).toContain("042517");
      expect(mail.text).toContain("5");
      expect(mail.text).not.toContain("http");
    },
  );
});
