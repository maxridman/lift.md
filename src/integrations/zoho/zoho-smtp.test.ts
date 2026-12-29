import { createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

import { createZohoGateway } from "./zoho";

/**
 * Sending over SMTP against a small scripted server: who gets the message is
 * decided by the envelope, and a lost answer is told apart from a refusal.
 */
interface Script {
  auth?: string;
  /** Answers by recipient address; others are accepted. */
  rcpt?: Record<string, string>;
  data?: string;
  /** "drop" ends the connection instead of answering. */
  afterText?: string;
}

interface Seen {
  commands: string[];
  text: string;
}

function talk(socket: Socket, script: Script, seen: Seen) {
  const say = (line: string) =>
    line === "drop" ? socket.destroy() : void socket.write(`${line}\r\n`);
  let buffer = "";
  let inText = false;
  say("220 test");
  socket.on("error", () => undefined);
  socket.on("data", (chunk) => {
    buffer += chunk.toString("latin1");
    for (;;) {
      const end = buffer.indexOf(inText ? "\r\n.\r\n" : "\r\n");
      if (end === -1) return;
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + (inText ? 5 : 2));
      if (inText) {
        inText = false;
        seen.text = line;
        say(script.afterText ?? "250 taken");
        continue;
      }
      seen.commands.push(line);
      if (line.startsWith("EHLO")) say("250-test\r\n250 AUTH PLAIN");
      else if (line.startsWith("AUTH")) say(script.auth ?? "235 ok");
      else if (line.startsWith("RCPT")) {
        say(script.rcpt?.[/<(.*)>/.exec(line)?.[1] ?? ""] ?? "250 ok");
      } else if (line === "DATA") {
        const answer = script.data ?? "354 go on";
        inText = answer.startsWith("354");
        say(answer);
      } else say("250 ok");
    }
  });
}

describe("Zoho SMTP", () => {
  let server: Server;
  let seen: Seen;
  let script: Script;
  let port: number;

  beforeEach(async () => {
    seen = { commands: [], text: "" };
    script = {};
    server = createServer((socket) => talk(socket, script, seen));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(() => new Promise((done) => server.close(done)));

  const send = (to: string[]) =>
    createZohoGateway({
      imap: { host: "127.0.0.1", port: 1 },
      smtp: { host: "127.0.0.1", port },
      testServer: true,
    })
      .open({ address: "service@x.md", password: "app-pass" })
      .send(Buffer.from("Subject: Test\r\n\r\nHello\r\n"), { from: "service@x.md", to });

  it("sends the message as it is to everyone in the envelope", async () => {
    await expect(send(["a@y.md", "hidden@y.md"])).resolves.toEqual({ refused: [] });
    expect(seen.text).toBe("Subject: Test\r\n\r\nHello");
    expect(seen.commands.filter((c) => c.startsWith("RCPT"))).toEqual([
      "RCPT TO:<a@y.md>",
      "RCPT TO:<hidden@y.md>",
    ]);
  });

  it("names the recipients the server refused when others got it", async () => {
    script.rcpt = { "gone@y.md": "550 no such user" };
    await expect(send(["a@y.md", "gone@y.md"])).resolves.toEqual({ refused: ["gone@y.md"] });
  });

  it.each([
    ["a wrong password", { auth: "535 bad password" }, "invalid_grant"],
    ["a sign-in that can't be checked now", { auth: "454 try later" }, "rate_limited"],
    ["no recipient taken", { rcpt: { "a@y.md": "550 no such user" } }, "refused"],
    ["a refused message", { afterText: "554 spam" }, "refused"],
    ["too many messages", { afterText: "451 slow down" }, "rate_limited"],
    ["a break before the text", { data: "drop" }, "unavailable"],
    ["a break after the text", { afterText: "drop" }, "unconfirmed"],
  ])("reports %s", async (_name, given: Script, code) => {
    script = given;
    await expect(send(["a@y.md"])).rejects.toMatchObject({ name: "MailProviderError", code });
  });

  it("never puts the address or the password in an error", async () => {
    script = { auth: "535 service@x.md app-pass" };
    const error = await send(["a@y.md"]).catch((e: Error) => e);
    expect(String(error)).not.toMatch(/service@|app-pass/);
  });
});
