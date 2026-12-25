import { describe, expect, it } from "vitest";

import { createGmailGateway } from "./gmail";
import { GmailError } from "./types";

interface Call {
  url: string;
  method: string;
  body: string | null;
  auth: string | null;
}

/** A scripted fetch: each answer is consumed in order and every request is recorded. */
function scripted(answers: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : init?.body ? String(init.body) : null,
      auth: headers.get("authorization"),
    });
    const next = answers.shift();
    if (!next) throw new Error("no scripted answer left");
    if (next.status === 204) return new Response(null, { status: 204 });
    return new Response(typeof next.body === "string" ? next.body : JSON.stringify(next.body), {
      status: next.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { calls, fetchFn };
}

const b64url = (s: string) => Buffer.from(s).toString("base64url");
/** An ID token as Google's token endpoint returns it; the claims default to a valid one. */
const idToken = (claims: object) =>
  `${b64url('{"alg":"RS256"}')}.${b64url(
    JSON.stringify({
      iss: "https://accounts.google.com",
      aud: "client-1",
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...claims,
    }),
  )}.sig`;

const config = { clientId: "client-1", clientSecret: "secret-1", sleep: async () => {} };
const accessOk = {
  status: 200,
  body: { access_token: "at-1", expires_in: 3600, token_type: "Bearer" },
};

describe("Gmail gateway", () => {
  it("builds the consent URL with PKCE, offline access and the modify scope", () => {
    const gw = createGmailGateway({ ...config, fetch: scripted([]).fetchFn });
    const url = new URL(
      gw.authUrl({
        state: "st",
        codeChallenge: "cc",
        redirectUri: "https://crm.lift.md/api/v1/mail/oauth/callback",
        loginHint: "ana@lift.md",
      }),
    );
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const p = Object.fromEntries(url.searchParams);
    expect(p).toMatchObject({
      client_id: "client-1",
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      code_challenge: "cc",
      code_challenge_method: "S256",
      state: "st",
      login_hint: "ana@lift.md",
    });
    expect(p.scope!.split(" ").sort()).toEqual(
      ["email", "https://www.googleapis.com/auth/gmail.modify", "openid"].sort(),
    );
  });

  it("exchanges a code and reads the verified address from the ID token", async () => {
    const { calls, fetchFn } = scripted([
      {
        status: 200,
        body: {
          access_token: "at",
          refresh_token: "rt",
          scope: "openid email https://www.googleapis.com/auth/gmail.modify",
          id_token: idToken({ email: "Ana@Lift.md", email_verified: true }),
        },
      },
    ]);
    const gw = createGmailGateway({ ...config, fetch: fetchFn });
    const got = await gw.exchangeCode("code-1", "verifier-1", "https://x/cb");
    expect(got).toEqual({
      refreshToken: "rt",
      email: "ana@lift.md",
      scope: "openid email https://www.googleapis.com/auth/gmail.modify",
    });
    expect(calls[0]!.url).toBe("https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(calls[0]!.body!);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code_verifier")).toBe("verifier-1");
  });

  it("refuses a grant without a refresh token or with an unverified address", async () => {
    const noRefresh = scripted([
      {
        status: 200,
        body: {
          access_token: "at",
          scope: "x",
          id_token: idToken({ email: "a@lift.md", email_verified: true }),
        },
      },
    ]);
    await expect(
      createGmailGateway({ ...config, fetch: noRefresh.fetchFn }).exchangeCode("c", "v", "r"),
    ).rejects.toMatchObject({ code: "bad_response" });
    const unverified = scripted([
      {
        status: 200,
        body: {
          access_token: "at",
          refresh_token: "rt",
          scope: "x",
          id_token: idToken({ email: "a@lift.md", email_verified: false }),
        },
      },
    ]);
    await expect(
      createGmailGateway({ ...config, fetch: unverified.fetchFn }).exchangeCode("c", "v", "r"),
    ).rejects.toMatchObject({ code: "refused" });
  });

  it("refuses an ID token for another client, from another issuer or expired", async () => {
    for (const bad of [
      { aud: "someone-else" },
      { iss: "https://evil.example" },
      { exp: Math.floor(Date.now() / 1000) - 60 },
    ]) {
      const { fetchFn } = scripted([
        {
          status: 200,
          body: {
            access_token: "at",
            refresh_token: "rt",
            scope: "x",
            id_token: idToken({ email: "a@lift.md", email_verified: true, ...bad }),
          },
        },
      ]);
      await expect(
        createGmailGateway({ ...config, fetch: fetchFn }).exchangeCode("c", "v", "r"),
      ).rejects.toMatchObject({ code: "refused" });
    }
  });

  it("refuses a grant where the user unticked the Gmail permission", async () => {
    const { fetchFn } = scripted([
      {
        status: 200,
        body: {
          access_token: "at",
          refresh_token: "rt",
          scope: "openid email",
          id_token: idToken({ email: "a@lift.md", email_verified: true }),
        },
      },
    ]);
    await expect(
      createGmailGateway({ ...config, fetch: fetchFn }).exchangeCode("c", "v", "r"),
    ).rejects.toMatchObject({ code: "refused" });
  });

  it("changes labels on at most 1000 messages per Gmail call", async () => {
    const { calls, fetchFn } = scripted([
      accessOk,
      { status: 204, body: "" },
      { status: 204, body: "" },
    ]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    const ids = Array.from({ length: 1500 }, (_, i) => `m${i}`);
    await client.modify(ids, [], ["UNREAD"]);
    expect(
      calls.slice(1).map((c) => (JSON.parse(c.body!) as { ids: string[] }).ids.length),
    ).toEqual([1000, 500]);
  });

  it("maps a connection lost while reading an answer to unavailable and retries it", async () => {
    let n = 0;
    const fetchFn = (async () => {
      n += 1;
      if (n === 1) return new Response(JSON.stringify(accessOk.body), { status: 200 });
      if (n === 2) {
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"email'));
            controller.error(new TypeError("socket hang up"));
          },
        });
        return new Response(body, { status: 200 });
      }
      return new Response(JSON.stringify({ emailAddress: "a@lift.md", historyId: "5" }), {
        status: 200,
      });
    }) as typeof fetch;
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    await expect(client.profile()).resolves.toMatchObject({ historyId: "5" });
    expect(n).toBe(3);
  });

  it("never retries a send, so a slow Gmail can't send a reply twice", async () => {
    const { calls, fetchFn } = scripted([accessOk, { status: 503, body: {} }]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    await expect(client.send(Buffer.from("raw"), "t1")).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(calls).toHaveLength(2);
  });

  it("refuses an oversized answer before parsing it", async () => {
    const huge = JSON.stringify({
      emailAddress: "a@lift.md",
      historyId: "1",
      pad: "x".repeat(3_000_000),
    });
    const { fetchFn } = scripted([accessOk, { status: 200, body: huge }]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    await expect(client.profile()).rejects.toMatchObject({ code: "bad_response" });
  });

  it("keeps the first of repeated headers and cleans a Message-ID used in a search", async () => {
    const { calls, fetchFn } = scripted([
      accessOk,
      {
        status: 200,
        body: {
          id: "m1",
          threadId: "t1",
          internalDate: "1",
          sizeEstimate: 1,
          payload: {
            headers: [
              { name: "From", value: "real@client.md" },
              { name: "FROM", value: "forged@evil.example" },
            ],
          },
        },
      },
      { status: 200, body: {} },
    ]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    expect((await client.getMeta("m1")).headers.from).toBe("real@client.md");
    await client.findByMessageId('<a b"c{d}@x.md> OR in:anywhere');
    expect(new URL(calls[2]!.url).searchParams.get("q")).toBe("rfc822msgid:<abcd@x.md>");
  });

  it("maps invalid_grant to a stable code without echoing the token", async () => {
    const { fetchFn } = scripted([{ status: 400, body: { error: "invalid_grant" } }]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt-secret");
    const err = await client.profile().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GmailError);
    expect((err as GmailError).code).toBe("invalid_grant");
    expect(String((err as Error).message)).not.toContain("rt-secret");
  });

  it("refreshes once, then calls Gmail with the access token", async () => {
    const { calls, fetchFn } = scripted([
      accessOk,
      { status: 200, body: { emailAddress: "ana@lift.md", historyId: "100" } },
      { status: 200, body: { labels: [{ id: "INBOX", name: "INBOX", type: "system" }] } },
    ]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    expect(await client.profile()).toEqual({ email: "ana@lift.md", historyId: "100" });
    expect(await client.listLabels()).toEqual([{ id: "INBOX", name: "INBOX", type: "system" }]);
    expect(calls.map((c) => c.url)).toEqual([
      "https://oauth2.googleapis.com/token",
      "https://gmail.googleapis.com/gmail/v1/users/me/profile",
      "https://gmail.googleapis.com/gmail/v1/users/me/labels",
    ]);
    expect(calls[1]!.auth).toBe("Bearer at-1");
  });

  it("flattens history into added, deleted and label changes", async () => {
    const { calls, fetchFn } = scripted([
      accessOk,
      {
        status: 200,
        body: {
          historyId: "205",
          nextPageToken: "p2",
          history: [
            {
              id: "201",
              messagesAdded: [{ message: { id: "m1", threadId: "t1", labelIds: ["INBOX"] } }],
            },
            {
              id: "202",
              labelsRemoved: [
                {
                  message: { id: "m1", threadId: "t1", labelIds: ["INBOX"] },
                  labelIds: ["UNREAD"],
                },
              ],
            },
            { id: "203", messagesDeleted: [{ message: { id: "m0", threadId: "t0" } }] },
          ],
        },
      },
    ]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    const page = await client.listHistory("200");
    expect(page).toEqual({
      historyId: "205",
      nextPageToken: "p2",
      changes: [
        { kind: "added", messageId: "m1", threadId: "t1" },
        { kind: "labels", messageId: "m1", threadId: "t1", labelIds: ["INBOX"] },
        { kind: "deleted", messageId: "m0", threadId: "t0" },
      ],
    });
    const url = new URL(calls[1]!.url);
    expect(url.searchParams.get("startHistoryId")).toBe("200");
  });

  it("reports an expired history cursor as cursor_expired", async () => {
    const { fetchFn } = scripted([accessOk, { status: 404, body: { error: { code: 404 } } }]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    await expect(client.listHistory("1")).rejects.toMatchObject({ code: "cursor_expired" });
  });

  it("retries 429 and 5xx with backoff, then gives up as rate_limited", async () => {
    const slept: number[] = [];
    const { calls, fetchFn } = scripted([
      accessOk,
      { status: 503, body: {} },
      { status: 200, body: { emailAddress: "a@lift.md", historyId: "1" } },
      { status: 429, body: {} },
      { status: 429, body: {} },
      { status: 429, body: {} },
      { status: 429, body: {} },
    ]);
    const client = createGmailGateway({
      ...config,
      fetch: fetchFn,
      sleep: async (ms) => void slept.push(ms),
    }).forMailbox("rt");
    await expect(client.profile()).resolves.toMatchObject({ historyId: "1" });
    await expect(client.profile()).rejects.toMatchObject({ code: "rate_limited" });
    expect(calls).toHaveLength(7);
    expect(slept.length).toBeGreaterThanOrEqual(3);
  });

  it("refreshes the access token again after a 401", async () => {
    const { calls, fetchFn } = scripted([
      accessOk,
      { status: 401, body: {} },
      { status: 200, body: { access_token: "at-2", expires_in: 3600 } },
      { status: 200, body: { emailAddress: "a@lift.md", historyId: "9" } },
    ]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    await expect(client.profile()).resolves.toMatchObject({ historyId: "9" });
    expect(calls[3]!.auth).toBe("Bearer at-2");
  });

  it("gets metadata headers, raw bytes and attachments", async () => {
    const raw = "From: a@b.md\r\nSubject: Hi\r\n\r\nbody";
    const { calls, fetchFn } = scripted([
      accessOk,
      {
        status: 200,
        body: {
          id: "m1",
          threadId: "t1",
          labelIds: ["INBOX", "UNREAD"],
          internalDate: "1765600000000",
          sizeEstimate: 1200,
          payload: {
            headers: [
              { name: "From", value: "a@b.md" },
              { name: "Cc", value: "c@d.md" },
            ],
          },
        },
      },
      {
        status: 200,
        body: {
          id: "m1",
          threadId: "t1",
          labelIds: ["INBOX"],
          internalDate: "1765600000000",
          raw: b64url(raw),
        },
      },
      { status: 200, body: { size: 3, data: b64url("pdf") } },
    ]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    const meta = await client.getMeta("m1");
    expect(meta).toEqual({
      id: "m1",
      threadId: "t1",
      labelIds: ["INBOX", "UNREAD"],
      internalDate: 1765600000000,
      sizeEstimate: 1200,
      headers: { from: "a@b.md", cc: "c@d.md" },
    });
    expect(new URL(calls[1]!.url).searchParams.getAll("metadataHeaders")).toContain("Delivered-To");
    expect((await client.getRaw("m1")).raw.toString()).toBe(raw);
    expect((await client.getAttachment("m1", "a1")).toString()).toBe("pdf");
  });

  it("finds a message by its RFC Message-ID, sends into a thread and modifies labels", async () => {
    const { calls, fetchFn } = scripted([
      accessOk,
      { status: 200, body: { messages: [{ id: "m9", threadId: "t9" }] } },
      { status: 200, body: { resultSizeEstimate: 0 } },
      { status: 200, body: { id: "m10", threadId: "t9" } },
      { status: 204, body: "" },
    ]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    expect(await client.findByMessageId("<mail-out-1@lift.md>")).toBe("m9");
    expect(await client.findByMessageId("<none@lift.md>")).toBeNull();
    expect(await client.send(Buffer.from("raw mail"), "t9")).toEqual({ id: "m10", threadId: "t9" });
    expect(JSON.parse(calls[3]!.body!)).toEqual({ raw: b64url("raw mail"), threadId: "t9" });
    expect(new URL(calls[1]!.url).searchParams.get("q")).toBe("rfc822msgid:<mail-out-1@lift.md>");
    await client.modify(["m1"], ["TRASH"], ["INBOX"]);
    expect(calls[4]!.url).toBe(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/batchModify",
    );
    expect(JSON.parse(calls[4]!.body!)).toEqual({
      ids: ["m1"],
      addLabelIds: ["TRASH"],
      removeLabelIds: ["INBOX"],
    });
  });

  it("sends a large message through the upload address, once, keeping its conversation", async () => {
    const { calls, fetchFn } = scripted([
      accessOk,
      { status: 200, body: { id: "m11", threadId: "t9" } },
      { status: 503, body: {} },
    ]);
    const bodies: Uint8Array[] = [];
    const client = createGmailGateway({
      ...config,
      fetch: (async (url: string, init?: RequestInit) => {
        if (init?.body instanceof Uint8Array) bodies.push(init.body);
        return fetchFn(url, init);
      }) as typeof fetch,
    }).forMailbox("rt");
    const raw = Buffer.alloc(4 * 1024 * 1024, "a");
    expect(await client.send(raw, "t9")).toEqual({ id: "m11", threadId: "t9" });
    expect(calls[1]!.url).toBe(
      "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart",
    );
    const sent = Buffer.from(bodies[0]!);
    expect(sent.subarray(0, 300).toString()).toMatch(
      /application\/json[^]*\{"threadId":"t9"\}[^]*message\/rfc822\r\n\r\naaa/,
    );
    expect(sent.length).toBeGreaterThan(raw.length);
    await expect(client.send(raw)).rejects.toMatchObject({ code: "unavailable" });
    expect(calls).toHaveLength(3);
  });

  it("revokes a token and treats an already invalid one as revoked", async () => {
    const { calls, fetchFn } = scripted([
      { status: 200, body: {} },
      { status: 400, body: { error: "invalid_token" } },
    ]);
    const gw = createGmailGateway({ ...config, fetch: fetchFn });
    await gw.revoke("rt-1");
    await gw.revoke("rt-2");
    expect(calls[0]!.url).toBe("https://oauth2.googleapis.com/revoke");
  });

  it("refuses an answer that doesn't match the expected shape", async () => {
    const { fetchFn } = scripted([accessOk, { status: 200, body: { nope: true } }]);
    const client = createGmailGateway({ ...config, fetch: fetchFn }).forMailbox("rt");
    await expect(client.profile()).rejects.toMatchObject({ code: "bad_response" });
  });
});
