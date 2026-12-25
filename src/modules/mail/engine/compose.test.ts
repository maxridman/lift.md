import { describe, expect, it } from "vitest";

import {
  buildBody,
  cleanLine,
  fillSignature,
  forwardSubject,
  outgoingMessageId,
  parseRecipients,
  quotableHtml,
  type QuotedMessage,
  referencesOf,
  replyRecipients,
  replySubject,
  textToHtml,
} from "./compose";

const p = (role: string, address: string) => ({ role, address });

describe("typed text", () => {
  it("escapes markup, keeps line breaks and links web addresses", () => {
    expect(textToHtml("Hi <b>\nsee https://lift.md/a?b=1&c=2.")).toBe(
      'Hi &lt;b&gt;<br>\nsee <a href="https://lift.md/a?b=1&amp;c=2">https://lift.md/a?b=1&amp;c=2</a>.',
    );
  });

  it("never lets a typed address break out of the link", () => {
    const html = textToHtml('https://x.md/"onclick="alert(1) javascript:alert(1)');
    expect(html).not.toMatch(/<a[^>]*onclick/);
    expect(html).not.toContain('href="javascript');
  });
});

describe("subjects", () => {
  it("adds one prefix only", () => {
    expect(replySubject("Oferta")).toBe("Re: Oferta");
    expect(replySubject("RE: Oferta")).toBe("RE: Oferta");
    expect(replySubject("Ответ: Лифт")).toBe("Ответ: Лифт");
    expect(forwardSubject("Re: Oferta")).toBe("Fwd: Re: Oferta");
    expect(forwardSubject("FW: Oferta")).toBe("FW: Oferta");
  });

  it("can't carry a second header line", () => {
    expect(cleanLine("Hi\r\nBcc: spy@x.md")).toBe("Hi Bcc: spy@x.md");
  });
});

describe("recipients", () => {
  it("reads lists, names and pasted lines", () => {
    expect(
      parseRecipients('Ana <ANA@x.md>; ion@x.md, "Popescu, Dan" <dan@x.md>\nion@x.md oleg@x.md'),
    ).toEqual({ addresses: ["ana@x.md", "ion@x.md", "dan@x.md", "oleg@x.md"], invalid: [] });
  });

  it("reports what is not an address", () => {
    expect(parseRecipients("ana@x.md, ion, a@b")).toEqual({
      addresses: ["ana@x.md"],
      invalid: ["ion", "a@b"],
    });
    expect(parseRecipients("  ")).toEqual({ addresses: [], invalid: [] });
  });

  const incoming = {
    direction: "in" as const,
    participants: [
      p("from", "client@x.md"),
      p("to", "Me@lift.md"),
      p("to", "office@lift.md"),
      p("cc", "boss@x.md"),
      p("cc", "office@lift.md"),
    ],
  };

  it("answers the sender, or everyone but the mailbox itself", () => {
    expect(replyRecipients(incoming, "me@lift.md", false)).toEqual({ to: ["client@x.md"], cc: [] });
    expect(replyRecipients(incoming, "me@lift.md", true)).toEqual({
      to: ["client@x.md", "office@lift.md"],
      cc: ["boss@x.md"],
    });
  });

  it("honours Reply-To", () => {
    const source = {
      ...incoming,
      participants: [...incoming.participants, p("reply_to", "r@x.md")],
    };
    expect(replyRecipients(source, "me@lift.md", false).to).toEqual(["r@x.md"]);
  });

  it("continues with the same people after one's own message", () => {
    const source = {
      direction: "out" as const,
      participants: [p("from", "me@lift.md"), p("to", "client@x.md"), p("cc", "boss@x.md")],
    };
    expect(replyRecipients(source, "me@lift.md", false)).toEqual({ to: ["client@x.md"], cc: [] });
    expect(replyRecipients(source, "me@lift.md", true).cc).toEqual(["boss@x.md"]);
  });

  it("keeps the mailbox when it is the only one", () => {
    const source = { direction: "in" as const, participants: [p("from", "me@lift.md")] };
    expect(replyRecipients(source, "me@lift.md", false).to).toEqual(["me@lift.md"]);
  });
});

describe("signatures", () => {
  const values = { name: "Ana <Pop>", email: "ana@lift.md", phone: "+37369000000" };

  it("fills a plain text signature", () => {
    expect(fillSignature("{name}\nTel: {phone}\nhttps://lift.md", values)).toBe(
      'Ana &lt;Pop&gt;<br>\nTel: +37369000000<br>\n<a href="https://lift.md">https://lift.md</a>',
    );
  });

  it("leaves out the line of a missing value", () => {
    expect(fillSignature("{name}\nTel: {phone}", { ...values, phone: null })).toBe(
      "Ana &lt;Pop&gt;",
    );
  });

  it("keeps the line breaks of text with a few inline tags", () => {
    expect(fillSignature("Salut,\n<b>{name}</b>\nTel: {phone}", { ...values, phone: null })).toBe(
      "Salut,<br>\n<b>Ana &lt;Pop&gt;</b>",
    );
  });

  it("fills HTML without letting a name add markup", () => {
    expect(fillSignature("<p><b>{name}</b> {phone}</p>", { ...values, phone: null })).toBe(
      "<p><b>Ana &lt;Pop&gt;</b> </p>",
    );
  });
});

describe("threading headers", () => {
  it("answers with the source's chain and itself", () => {
    expect(
      referencesOf({ "message-id": "<c@x>", references: "<a@x> <b@x>", "in-reply-to": "<b@x>" }),
    ).toEqual({ inReplyTo: "<c@x>", references: ["<a@x>", "<b@x>", "<c@x>"] });
    expect(referencesOf({})).toEqual({ inReplyTo: null, references: [] });
  });

  it("keeps the first and the latest of a long chain", () => {
    const many = Array.from({ length: 60 }, (_, i) => `<m${i}@x>`).join(" ");
    const { references } = referencesOf({ "message-id": "<z@x>", references: many });
    expect(references).toHaveLength(21);
    expect(references[0]).toBe("<m0@x>");
    expect(references.at(-1)).toBe("<z@x>");
  });

  it("uses the same Message-ID on every attempt", () => {
    expect(outgoingMessageId("1", "ana@lift.md")).toBe("<mail-out-1@lift.md>");
  });
});

describe("the whole message", () => {
  const quote: QuotedMessage = {
    from: "Client <c@x.md>",
    to: "me@lift.md",
    cc: "",
    subject: "Oferta",
    sentAt: "25.12.2026 10:00",
    text: "Buna\n\nziua",
    html: '<p>Buna</p><img data-cid="logo"><img data-remote-src="https://x.md/a.png">',
  };

  it("puts the signature between the reply and the quote", () => {
    const { text, html } = buildBody({
      kind: "reply",
      body: "Da",
      signatureHtml: "<b>Ana</b>",
      signatureText: "Ana",
      quote,
    });
    expect(text).toBe("Da\n\n-- \nAna\n\n25.12.2026 10:00, Client <c@x.md>:\n> Buna\n>\n> ziua");
    expect(html.indexOf("Da")).toBeLessThan(html.indexOf("<b>Ana</b>"));
    expect(html.indexOf("<b>Ana</b>")).toBeLessThan(html.indexOf("<blockquote"));
    expect(html).toContain("Client &lt;c@x.md&gt;");
    expect(html).toContain('<img src="https://x.md/a.png">');
    expect(html).not.toContain("logo");
  });

  it("forwards the header lines and the pictures that travel along", () => {
    const { text, html } = buildBody({
      kind: "forward",
      body: "FYI",
      signatureHtml: null,
      signatureText: null,
      quote: { ...quote, cc: "boss@x.md" },
      inline: new Set(["logo"]),
    });
    expect(text).toContain("Subject: Oferta\nTo: me@lift.md\nCc: boss@x.md\n\nBuna");
    expect(html).toContain('<img src="cid:logo">');
    expect(html).not.toContain("<blockquote");
  });

  it("is just the text for a new message", () => {
    expect(
      buildBody({
        kind: "new",
        body: "Hi\n",
        signatureHtml: null,
        signatureText: null,
        quote: null,
      }),
    ).toEqual({ text: "Hi", html: "<div>Hi</div>" });
  });

  it("drops an unknown inline picture", () => {
    expect(quotableHtml('<img alt="a" data-cid="x">')).toBe("");
  });
});
