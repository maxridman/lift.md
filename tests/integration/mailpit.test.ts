import { createFakeStorage } from "../../src/integrations/s3/fake";
import { randomBytes } from "node:crypto";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { mailerFromEnv } from "../../src/composition";
import { requestAuthEmail } from "../../src/modules/notifications";
import { createSecretBox } from "../../src/platform/crypto";
import { parseServerEnv } from "../../src/platform/env";
import { createJobs } from "../../src/platform/jobs";
import { relayOutbox } from "../../src/platform/outbox";
import { deliverHandler } from "../../src/worker/handlers/notifications";
import { subscribersOf } from "../../src/worker/subscriptions";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Plan row 4 exit check: one outbox row goes end to end to Mailpit through
 * the real SMTP adapter. Runs where MAILPIT_URL (the Mailpit API, for example
 * http://localhost:8025) and SMTP_URL point at a Mailpit; CI starts one.
 */
const mailpit = process.env.MAILPIT_URL;
const describeWithMailpit = mailpit && process.env.SMTP_URL ? describeWithDb : describe.skip;

describeWithMailpit("auth email end to end to Mailpit", () => {
  let database: TempDatabase;
  let pool: Pool;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("delivers the set-password email", async () => {
    const db = drizzle(pool);
    const env = parseServerEnv({
      ...process.env,
      DATABASE_URL: database.url,
      MAIL_FROM: "lift.md <no-reply@lift.local>",
    });
    const mailer = mailerFromEnv(env);
    const box = createSecretBox(new Map([[1, randomBytes(32)]]));
    const boss = createJobs(database.url);
    boss.on("error", () => undefined);
    await boss.start();
    try {
      const recipient = `e2e-${randomBytes(4).toString("hex")}@lift.local`;
      const link = `https://ops.lift.md/set-password?token=${randomBytes(16).toString("hex")}`;
      await db.transaction((tx) =>
        requestAuthEmail(
          tx,
          null,
          { template: "identity.set_password", recipient, locale: "ro", link, hours: 72 },
          box,
        ),
      );
      expect(await relayOutbox(db, boss, subscribersOf)).toEqual({ published: 1, failed: 0 });
      const [job] = await boss.fetch("notifications.deliver");
      expect(await deliverHandler(db, { mailer, box, storage: createFakeStorage() }, 5)(job!)).toBe(
        "sent",
      );

      const search = await fetch(
        `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${recipient}`)}`,
      );
      const found = (await search.json()) as { messages: { ID: string; Subject: string }[] };
      expect(found.messages).toHaveLength(1);
      expect(found.messages[0]?.Subject).toBe("Contul dvs. lift.md Operations");
      const message = (await (
        await fetch(`${mailpit}/api/v1/message/${found.messages[0]!.ID}`)
      ).json()) as {
        Text: string;
      };
      expect(message.Text).toContain(link);
    } finally {
      await boss.stop({ graceful: false });
      mailer.close();
    }
  });
});
