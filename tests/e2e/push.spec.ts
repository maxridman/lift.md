import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { newId } from "../../src/platform/ids";
import {
  dbNow,
  freshFirstAdmin,
  passCodeIfAsked,
  PASSWORD,
  setPasswordFromLink,
  signIn,
  signOut,
} from "./support/auth-db";

/**
 * Push notifications (ADR-119). The browser's own push service can't be
 * reached from a test, so `subscribe` answers with a made-up address and the
 * push itself is handed to the real service worker through DevTools. Sending
 * is covered by tests/integration/push-notices.test.ts.
 */
// The headless shell, Playwright's default, always answers "denied" for
// Notification.permission, even when granted; the full Chromium is honest.
test.use({ channel: "chromium" });
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const email = `push-${stamp}@lift.local`;
const name = `Push ${stamp}`;

async function query<T extends Record<string, unknown>>(statement: ReturnType<typeof sql>) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    return (await drizzle(pool).execute<T>(statement)).rows;
  } finally {
    await pool.end();
  }
}

/** The person's devices in the database. */
const deviceCount = async () =>
  (
    await query<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM notifications.push_subscription s
        JOIN identity."user" u ON u.id = s.user_id WHERE u.email = ${email}`)
  )[0]!.n;

/** An unread notice of the person's own that opens the task list. */
async function notice(): Promise<string> {
  const id = newId();
  const data = JSON.stringify({ taskId: newId(), title: "Check the pump", from: "Ana" });
  await query(sql`
    INSERT INTO notifications.notification (id, user_id, template, data, created_at)
    SELECT ${id}, id, 'tasks.task.assigned', ${data}::jsonb, now()
      FROM identity."user" WHERE email = ${email}`);
  return id;
}

const isRead = async (id: string) =>
  (
    await query<{ read_at: Date | null }>(
      sql`SELECT read_at FROM notifications.notification WHERE id = ${id}`,
    )
  )[0]!.read_at !== null;

async function allowPush(context: BrowserContext, baseURL: string) {
  await context.grantPermissions(["notifications"], { origin: baseURL });
  await context.addInitScript(() => {
    let current: unknown = null;
    PushManager.prototype.getSubscription = async () => current as PushSubscription | null;
    PushManager.prototype.subscribe = async (options) => {
      const b64 = (bytes: Uint8Array) =>
        btoa(String.fromCharCode(...bytes))
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replaceAll("=", "");
      const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
        "deriveBits",
      ]);
      const keys = {
        p256dh: b64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
        auth: b64(crypto.getRandomValues(new Uint8Array(16))),
      };
      current = {
        endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`,
        options: { applicationServerKey: options?.applicationServerKey },
        toJSON: () => ({ keys }),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      };
      return current as PushSubscription;
    };
  });
}

async function expectNoAxeViolations(page: Page) {
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual(
    [],
  );
}

test("turn on from the start page, see it in the Profile, sign out turns it off", async ({
  page,
  context,
  baseURL,
}) => {
  await allowPush(context, baseURL!);
  await setPasswordFromLink(page, await freshFirstAdmin(email, name));
  await signIn(page, email);

  const offer = page.getByTestId("push-offer");
  await expect(offer).toContainText("Turn on notifications on this computer?");
  await expectNoAxeViolations(page);
  await offer.getByRole("button", { name: "Turn On" }).click();
  await expect(offer).toHaveCount(0);
  expect(await deviceCount()).toBe(1);

  await page.goto("/en/profile");
  await page.getByRole("heading", { name: "Notifications", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Push: Tasks" })).toBeChecked();
  const devices = page.getByTestId("push-devices");
  await expect(devices).toContainText("This device");
  await expect(devices.getByRole("button", { name: "Send a Test" })).toBeVisible();
  await expectNoAxeViolations(page);

  await signOut(page, new RegExp(name), "Sign out");
  await expect(page).toHaveURL(/\/en\/login/);
  await expect.poll(deviceCount).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem("lift.push.device"))).toBeNull();
});

test("the service worker shows a push, and the page it opens marks the notice read", async ({
  page,
  context,
  baseURL,
}) => {
  await allowPush(context, baseURL!);
  await signIn(page, email);
  await page.getByTestId("push-offer").getByRole("button", { name: "Turn On" }).click();
  await expect(page.getByTestId("push-offer")).toHaveCount(0);

  const id = await notice();
  const url = `${baseURL}/en/notifications/open/${id}`;
  const cdp = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) =>
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const own = registrations.find((r) => r.scopeURL === `${baseURL}/`);
      if (own) resolve(own.registrationId);
    }),
  );
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL!,
    registrationId: await registered,
    data: JSON.stringify({
      web_push: 8030,
      notification: {
        title: "New task",
        body: "Check the pump",
        navigate: url,
        tag: id,
        silent: false,
        app_badge: "1",
      },
    }),
  });
  const shown = () =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return (await registration.getNotifications()).map((n) => ({
        title: n.title,
        body: n.body,
        url: (n.data as { url: string }).url,
      }));
    });
  await expect.poll(shown).toEqual([{ title: "New task", body: "Check the pump", url }]);

  await page.goto(url);
  await expect(page).toHaveURL(/\/en\/tasks/);
  expect(await isRead(id)).toBe(true);
  // Someone else's or a made-up notice opens the list and says nothing more.
  await page.goto(`/en/notifications/open/${newId()}`);
  await expect(page).toHaveURL(/\/en\/notifications$/);
});

test("a tapped push after the session ended goes through sign-in and comes back", async ({
  page,
}) => {
  const id = await notice();
  await page.goto(`/en/notifications/open/${id}`);
  await expect(page).toHaveURL(/\/en\/login\?next=/);
  expect(await isRead(id)).toBe(false);
  await page.getByLabel("Email or phone number").fill(email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(PASSWORD);
  const since = await dbNow();
  await page.getByRole("button", { name: "Sign in" }).click();
  await passCodeIfAsked(page, email, since);
  await expect(page).toHaveURL(/\/en\/tasks/);
  expect(await isRead(id)).toBe(true);
});
