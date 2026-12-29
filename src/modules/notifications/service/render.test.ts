import { renderAuthEmail, renderAuthSms, SMS_TEMPLATES, type SmsTemplate } from "./render";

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
      expect(mail.html).toMatch(/font-size:32px[^>]*>042517</);
      expect(mail.html).not.toContain("<a ");
    },
  );

  it.each([
    ["ro", "Setați Parola"],
    ["ru", "Задать Пароль"],
    ["en", "Set Password"],
  ] as const)(
    "gives the set-password email in %s a button and a clickable link",
    (locale, label) => {
      const { html } = renderAuthEmail("identity.set_password", locale, { link, hours: 24 });
      expect(html).toMatch(
        new RegExp(`<a href="${link.replace(/[?.]/g, "\\$&")}"[^>]*>${label}</a>`),
      );
      expect(html.split(`href="${link}"`)).toHaveLength(3);
      expect(html).toContain(`<html lang="${locale}">`);
    },
  );

  it("escapes markup in the HTML part", () => {
    const { html } = renderAuthEmail("identity.reset_password", "en", {
      link: 'https://ops.lift.md/x?a=1&b="><script>',
      hours: 1,
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("a=1&amp;b=&quot;&gt;&lt;script&gt;");
  });

  it("never makes a button of an address that is not http or https", () => {
    const { html } = renderAuthEmail("identity.set_password", "en", {
      link: "javascript:alert(1)",
      hours: 1,
    });
    expect(html).not.toContain("<a ");
  });
});

describe("renderAuthSms", () => {
  // Plain Latin letters only (Max 2026-12-29): Cyrillic or diacritics switch an SMS
  // to Unicode, which carries 70 characters a segment instead of 160.
  const LATIN_ONLY = /^[ -~]+$/;
  const templates = Object.keys(SMS_TEMPLATES) as SmsTemplate[];

  it.each(
    (["ro", "ru", "en"] as const).flatMap((locale) => templates.map((t) => [locale, t] as const)),
  )("writes the %s %s text in plain Latin letters within one segment", (locale, template) => {
    const isLink = template === "identity.set_password" || template === "identity.reset_password";
    // The longest real link: a ten-character SMS token on the set-password page.
    const link = `https://crm.lift.md/${locale}/reset-password?token=Xk7pQ2aB9d`;
    const text = renderAuthSms(
      template,
      locale,
      isLink ? { link, hours: 24 } : { code: "482913", minutes: 10 },
    );
    expect(text).toMatch(LATIN_ONLY);
    expect(text).toContain(isLink ? link : "482913");
    expect(text.length).toBeLessThanOrEqual(160);
  });
});
