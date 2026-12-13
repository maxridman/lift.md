import { describe, expect, it } from "vitest";

import { createFakeGmail, rawHeaders } from "./fake";

const mail = (id: string) =>
  `Message-ID: <${id}@x.md>\r\nFrom: Client <c@client.md>\r\nTo: ana@lift.md,\r\n  office@lift.md\r\nSubject: Lift stopped\r\n\r\nHello`;

describe("fake Gmail", () => {
  it("reads unfolded headers", () => {
    expect(rawHeaders(Buffer.from(mail("a")))).toMatchObject({
      to: "ana@lift.md, office@lift.md",
      subject: "Lift stopped",
    });
  });

  it("connects through its own consent URL and code", async () => {
    const g = createFakeGmail();
    const url = new URL(
      g.authUrl({
        state: "s1",
        codeChallenge: "c",
        redirectUri: "http://localhost:3000/cb",
        loginHint: "ana@lift.md",
      }),
    );
    expect(url.searchParams.get("state")).toBe("s1");
    const t = await g.exchangeCode(url.searchParams.get("code")!, "v", "r");
    expect(t).toMatchObject({ email: "ana@lift.md", refreshToken: "rt:ana@lift.md" });
    expect(await g.forMailbox(t.refreshToken).profile()).toMatchObject({ email: "ana@lift.md" });
  });

  it("logs history, expires it, relabels, sends and revokes", async () => {
    const g = createFakeGmail();
    g.addMailbox("ana@lift.md");
    const client = g.forMailbox("rt:ana@lift.md");
    const start = (await client.profile()).historyId;
    const m = g.deliver("ana@lift.md", { raw: mail("a") });
    await client.modify([m.id], [], ["UNREAD"]);
    const page = await client.listHistory(start);
    expect(page.changes.map((c) => c.kind)).toEqual(["added", "labels"]);
    expect(g.labelsOf("ana@lift.md", m.id)).toEqual(["INBOX"]);

    const sent = await client.send(Buffer.from(mail("out-1")), m.threadId);
    expect(sent.threadId).toBe(m.threadId);
    expect(await client.findByMessageId("<out-1@x.md>")).toBe(sent.id);

    g.expireHistory("ana@lift.md");
    await expect(client.listHistory(start)).rejects.toMatchObject({ code: "cursor_expired" });

    await g.revoke("rt:ana@lift.md");
    await expect(client.profile()).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("fails scripted calls", async () => {
    const g = createFakeGmail();
    g.addMailbox("ana@lift.md");
    g.failNext("ana@lift.md", "rate_limited");
    const client = g.forMailbox("rt:ana@lift.md");
    await expect(client.profile()).rejects.toMatchObject({ code: "rate_limited" });
    await expect(client.profile()).resolves.toBeTruthy();
  });
});
