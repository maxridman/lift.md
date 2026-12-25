import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  actorForSession,
  createAuth,
  createUser,
  deactivateUser,
  getUser,
  listUsers,
  reactivateUser,
  removePermissionOverride,
  resendSetPasswordLink,
  sendPasswordReset,
  setPermissionOverride,
  setUserRole,
  updateUser,
  userNames,
} from "../../src/modules/identity";
import { type Auth } from "../../src/modules/identity/auth/config";
import { type ActorContext, type UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { endOfDayInChisinau, todayInChisinau } from "../../src/platform/dates";
import { newId } from "../../src/platform/ids";
import { createSession, createUser as createUserRow } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 6 (plan row 6): user administration. Grants need a reason and are
 * audited, an expiry in the past is refused, the set-password link lasts
 * 24 h, the last user manager can't be removed, deactivation ends sessions.
 */
const APP_URL = "http://localhost:3000";
const box = createSecretBox(new Map([[1, randomBytes(32)]]));
const deps = { box, appUrl: APP_URL };

describeWithDb("user administration", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let auth: Auth;
  let admin: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    auth = createAuth({ db, secret: randomBytes(32).toString("hex"), appUrl: APP_URL, box });
    const adminId = await createUserRow(db, { role: "admin" });
    await withPassword(adminId);
    admin = await actorFor(adminId);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  /** A credential account, as if the user had set a password. */
  async function withPassword(userId: string): Promise<void> {
    await db.execute(sql`INSERT INTO identity.account
        (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (gen_random_uuid(), ${userId}, 'credential', ${userId}, 'x', now(), now())`);
  }

  async function actorFor(userId: string): Promise<UserActor> {
    const token = await createSession(db, userId, new Date(Date.now() + 86_400_000), new Date());
    const actor = await actorForSession(db, {
      sessionToken: token,
      requestId: newId(),
      now: new Date(),
    });
    if (!actor) throw new Error("no actor");
    return actor;
  }

  async function count(query: ReturnType<typeof sql>): Promise<number> {
    const { rows } = await db.execute<{ n: string }>(query);
    return Number(rows[0]?.n);
  }

  const email = () => `${newId()}@lift.local`;

  it("creates a user with an audit row and a 24-hour set-password link", async () => {
    const address = email();
    const { userId } = await createUser(
      db,
      auth,
      admin,
      { name: "Ana Contabil", email: address, phoneNumber: "+373 69 123 456", role: "accounting" },
      deps,
    );
    const user = await getUser(db, admin, userId);
    expect(user).toMatchObject({
      role: "accounting",
      status: "invited",
      phoneNumber: "+37369123456",
      locale: "ro",
    });
    expect(user.effective).toContain("billing.statement.approve");
    expect(
      await count(sql`SELECT count(*) AS n FROM audit.audit_log
                       WHERE entity_id = ${userId} AND action = 'identity.user.create'`),
    ).toBe(1);
    const { rows } = await db.execute<{ hours: number }>(sql`
      SELECT round(extract(epoch FROM expires_at - now()) / 3600)::int AS hours
        FROM identity.verification ORDER BY created_at DESC LIMIT 1`);
    expect(rows[0]?.hours).toBe(24);
    expect(
      await count(sql`SELECT count(*) AS n FROM notifications.delivery
                       WHERE recipient = ${address} AND template = 'identity.set_password'`),
    ).toBe(1);
    expect(
      await count(sql`SELECT count(*) AS n FROM platform.outbox
                       WHERE aggregate_id = ${userId} AND event_type = 'identity.user.created.v1'`),
    ).toBe(1);
  });

  it("names the people in an audit history, for audit.read only", async () => {
    const names = await userNames(db, admin, [admin.userId, newId(), "not-a-uuid"]);
    expect([...names.keys()]).toEqual([admin.userId]);
    const noAudit: ActorContext = { ...admin, permissions: new Set() };
    await expect(userNames(db, noAudit, [admin.userId])).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("refuses a taken email or phone number with a field error", async () => {
    const address = email();
    await createUser(db, auth, admin, { name: "One", email: address, role: "sales" }, deps);
    await expect(
      createUser(
        db,
        auth,
        admin,
        { name: "Two", email: address.toUpperCase(), role: "sales" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "email_taken" });
    await createUser(
      db,
      auth,
      admin,
      { name: "Three", email: email(), phoneNumber: "+37360000001", role: "sales" },
      deps,
    );
    await expect(
      createUser(
        db,
        auth,
        admin,
        { name: "Four", email: email(), phoneNumber: "+37360000001", role: "sales" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "phone_taken" });
    await expect(
      createUser(
        db,
        auth,
        admin,
        { name: "Five", email: email(), phoneNumber: "069", role: "sales" },
        deps,
      ),
    ).rejects.toThrow();
  });

  it("grants a sensitive permission with a reason and an expiry, audited", async () => {
    const { userId } = await createUser(
      db,
      auth,
      admin,
      { name: "Chief", email: email(), role: "management" },
      deps,
    );
    const expiresOn = todayInChisinau(new Date(Date.now() + 7 * 86_400_000));
    const expiresAt = endOfDayInChisinau(expiresOn);
    await setPermissionOverride(db, admin, {
      userId,
      permission: "billing.statement.approve",
      effect: "grant",
      reason: "Holiday cover for Ana",
      expiresOn,
    });
    const user = await getUser(db, admin, userId);
    expect(user.effective).toContain("billing.statement.approve");
    expect(user.overrides[0]).toMatchObject({
      effect: "grant",
      reason: "Holiday cover for Ana",
      active: true,
      lastDay: expiresOn,
      expiresAt,
    });
    const { rows } = await db.execute<{ reason: string; after: { sensitive: boolean } }>(sql`
      SELECT reason, after FROM audit.audit_log
       WHERE entity_id = ${userId} AND action = 'identity.permission.grant'`);
    expect(rows[0]).toMatchObject({ reason: "Holiday cover for Ana", after: { sensitive: true } });

    // After the expiry, the grant no longer applies.
    const later = await getUser(db, admin, userId, {
      now: () => new Date(expiresAt.getTime() + 1),
    });
    expect(later.effective).not.toContain("billing.statement.approve");
    expect(later.overrides[0]?.active).toBe(false);
  });

  it("grants and removes without a reason (optional, Max 2026-12-12), audited", async () => {
    const { userId } = await createUser(
      db,
      auth,
      admin,
      { name: "Lia", email: email(), role: "sales" },
      deps,
    );
    await setPermissionOverride(db, admin, {
      userId,
      permission: "register.import",
      effect: "grant",
      reason: "  ",
    });
    const detail = await getUser(db, admin, userId);
    expect(detail.overrides[0]).toMatchObject({ permission: "register.import", reason: null });
    await removePermissionOverride(db, admin, { userId, permission: "register.import" });
    const { rows } = await db.execute<{ action: string; reason: string | null }>(sql`
      SELECT action, reason FROM audit.audit_log WHERE entity_id = ${userId} AND action LIKE 'identity.permission.%'
      ORDER BY occurred_at`);
    expect(rows.map((r) => r.reason)).toEqual([null, null]);
  });

  it("refuses a grant with an expiry in the past", async () => {
    const { userId } = await createUser(
      db,
      auth,
      admin,
      { name: "Pat", email: email(), role: "sales" },
      deps,
    );
    await expect(
      setPermissionOverride(db, admin, {
        userId,
        permission: "register.import",
        effect: "grant",
        reason: "Import help",
        expiresOn: todayInChisinau(new Date(Date.now() - 86_400_000)),
      }),
    ).rejects.toMatchObject({
      code: "validation",
      errors: [{ path: "expiresOn", code: "expiry_in_past" }],
    });
    expect(
      await count(
        sql`SELECT count(*) AS n FROM identity.user_permission_override WHERE user_id = ${userId}`,
      ),
    ).toBe(0);
  });

  it("revokes a role default, and removing the override restores it", async () => {
    const { userId } = await createUser(
      db,
      auth,
      admin,
      { name: "Tech", email: email(), role: "technician" },
      deps,
    );
    await setPermissionOverride(db, admin, {
      userId,
      permission: "servicing.parts.write",
      effect: "revoke",
      reason: "Trainee, parts later",
    });
    expect((await getUser(db, admin, userId)).effective).not.toContain("servicing.parts.write");
    await removePermissionOverride(db, admin, {
      userId,
      permission: "servicing.parts.write",
      reason: "Trained now",
    });
    expect((await getUser(db, admin, userId)).effective).toContain("servicing.parts.write");
    expect(
      await count(sql`SELECT count(*) AS n FROM audit.audit_log
                       WHERE entity_id = ${userId} AND action = 'identity.permission.remove'`),
    ).toBe(1);
    await expect(
      removePermissionOverride(db, admin, {
        userId,
        permission: "servicing.parts.write",
        reason: "again",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("never leaves the company without a user manager", async () => {
    // Fresh database state: retire every manager but one.
    const lastId = await createUserRow(db, { role: "admin" });
    await withPassword(lastId);
    await db.execute(sql`UPDATE identity."user" SET deactivated_at = now()
                          WHERE role_code = 'admin' AND id <> ${lastId}`);
    const last = await actorFor(lastId);

    await expect(
      setPermissionOverride(db, last, {
        userId: lastId,
        permission: "identity.user.manage",
        effect: "revoke",
        reason: "testing",
      }),
    ).rejects.toMatchObject({ code: "last_admin" });
    await expect(
      deactivateUser(db, last, { userId: lastId, reason: "leaving" }),
    ).rejects.toMatchObject({ code: "last_admin" });

    // An invited admin who never set a password doesn't count.
    const { userId: invitedId } = await createUser(
      db,
      auth,
      last,
      { name: "New Admin", email: email(), role: "admin" },
      deps,
    );
    await expect(
      deactivateUser(db, last, { userId: lastId, reason: "leaving" }),
    ).rejects.toMatchObject({ code: "last_admin" });
    await deactivateUser(db, last, { userId: invitedId, reason: "Not needed" });

    // An expiring grant is not enough to hand over; a permanent one is.
    const { userId: maxId } = await createUser(
      db,
      auth,
      last,
      { name: "Max", email: email(), role: "management" },
      deps,
    );
    await withPassword(maxId);
    await setPermissionOverride(db, last, {
      userId: maxId,
      permission: "identity.user.manage",
      effect: "grant",
      reason: "Cover",
      expiresOn: todayInChisinau(new Date()),
    });
    const max = await actorFor(maxId);
    await expect(setUserRole(db, max, { userId: lastId, role: "sales" })).rejects.toMatchObject({
      code: "last_admin",
    });
    await setPermissionOverride(db, last, {
      userId: maxId,
      permission: "identity.user.manage",
      effect: "grant",
      reason: "Owner manages users",
    });
    const maxForGood = await actorFor(maxId);
    await setUserRole(db, maxForGood, { userId: lastId, role: "sales" });
    expect((await getUser(db, maxForGood, lastId)).role).toBe("sales");
    // Restore an admin so later tests keep a manager.
    await setUserRole(db, maxForGood, { userId: admin.userId, role: "admin" });
    await reactivateUser(db, maxForGood, { userId: admin.userId });
  });

  it("refuses changing one's own role or granting oneself a permission", async () => {
    await expect(
      setUserRole(db, admin, { userId: admin.userId, role: "accounting" }),
    ).rejects.toMatchObject({ code: "self_change" });
    await expect(
      setPermissionOverride(db, admin, {
        userId: admin.userId,
        permission: "billing.statement.approve",
        effect: "grant",
        reason: "I want to approve",
      }),
    ).rejects.toMatchObject({ code: "self_change" });
    expect(
      await count(sql`SELECT count(*) AS n FROM identity.user_permission_override
                       WHERE user_id = ${admin.userId}`),
    ).toBe(0);
  });

  it("deactivation ends the user's sessions at once, and reactivation lets them back", async () => {
    const { userId } = await createUser(
      db,
      auth,
      admin,
      { name: "Ion", email: email(), role: "servicing" },
      deps,
    );
    const token = await createSession(db, userId, new Date(Date.now() + 86_400_000), new Date());
    await deactivateUser(db, admin, { userId, reason: "Left the company" });
    expect(
      await actorForSession(db, { sessionToken: token, requestId: newId(), now: new Date() }),
    ).toBeNull();
    expect(
      await count(sql`SELECT count(*) AS n FROM identity.session WHERE user_id = ${userId}`),
    ).toBe(0);
    expect((await getUser(db, admin, userId)).status).toBe("deactivated");
    await expect(resendSetPasswordLink(db, auth, admin, { userId }, deps)).rejects.toMatchObject({
      code: "user_deactivated",
    });
    await reactivateUser(db, admin, { userId });
    expect((await getUser(db, admin, userId)).status).toBe("invited");
    await resendSetPasswordLink(db, auth, admin, { userId }, deps);
    // Once a password exists the user is active, in the list and the detail.
    await withPassword(userId);
    expect((await getUser(db, admin, userId)).status).toBe("active");
    expect((await listUsers(db, admin)).find((u) => u.id === userId)?.status).toBe("active");
    await expect(resendSetPasswordLink(db, auth, admin, { userId }, deps)).rejects.toMatchObject({
      code: "password_already_set",
    });
  });

  it("updates name, phone and language, audited", async () => {
    const { userId } = await createUser(
      db,
      auth,
      admin,
      { name: "Old Name", email: email(), role: "legal" },
      deps,
    );
    const { email: address } = await getUser(db, admin, userId);
    await updateUser(
      db,
      auth,
      admin,
      { userId, name: "New Name", email: address, phoneNumber: "+37379000009", locale: "ru" },
      deps,
    );
    expect(await getUser(db, admin, userId)).toMatchObject({
      name: "New Name",
      phoneNumber: "+37379000009",
      locale: "ru",
    });
    await updateUser(
      db,
      auth,
      admin,
      { userId, name: "New Name", email: address, phoneNumber: "", locale: "ru" },
      deps,
    );
    expect((await getUser(db, admin, userId)).phoneNumber).toBeNull();
    // The number itself never lands in the permanent audit log.
    expect(
      await count(sql`SELECT count(*) AS n FROM audit.audit_log
                       WHERE entity_id = ${userId}
                         AND (coalesce(after::text, '') || coalesce(before::text, '')) LIKE '%79000009%'`),
    ).toBe(0);
    expect(
      await count(sql`SELECT count(*) AS n FROM audit.audit_log
                       WHERE entity_id = ${userId} AND action = 'identity.user.update'`),
    ).toBe(2);
  });

  describe("changing the sign-in email", () => {
    const change = (ctx: ActorContext, userId: string, address: string) =>
      updateUser(
        db,
        auth,
        ctx,
        { userId, name: "Tatiana", email: address, phoneNumber: "", locale: "ru" },
        deps,
      );
    const linksTo = (address: string) =>
      count(sql`SELECT count(*) AS n FROM notifications.delivery
                 WHERE recipient = ${address} AND template = 'identity.set_password'`);
    const verifications = (userId: string) =>
      count(sql`SELECT count(*) AS n FROM identity.verification WHERE value = ${userId}`);

    it("changes an active user's email, voids links sent to the old one and keeps both addresses out of the audit", async () => {
      const oldAddress = email();
      const { userId } = await createUser(
        db,
        auth,
        admin,
        { name: "Tatiana", email: oldAddress, role: "accounting" },
        deps,
      );
      await withPassword(userId);
      expect(await verifications(userId)).toBe(1);
      const newAddress = email();

      await change(admin, userId, newAddress);

      expect((await getUser(db, admin, userId)).email).toBe(newAddress);
      expect(await verifications(userId)).toBe(0);
      expect(await linksTo(newAddress)).toBe(0);
      const { rows } = await db.execute<{ after: { emailChanged: boolean }; text: string }>(sql`
        SELECT after, coalesce(before::text, '') || after::text AS text FROM audit.audit_log
         WHERE entity_id = ${userId} AND action = 'identity.user.update'`);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.after.emailChanged).toBe(true);
      expect(rows[0]?.text).not.toContain(oldAddress);
      expect(rows[0]?.text).not.toContain(newAddress);
    });

    it("sends an invited user a new password link to the new address, and only then", async () => {
      const oldAddress = email();
      const { userId } = await createUser(
        db,
        auth,
        admin,
        { name: "Tatiana", email: oldAddress, role: "sales" },
        deps,
      );
      await change(admin, userId, oldAddress);
      expect(await linksTo(oldAddress)).toBe(1);

      const newAddress = email();
      await change(admin, userId, newAddress);
      expect(await linksTo(newAddress)).toBe(1);
      // The old address's link is void: one link is left, the new one.
      expect(await verifications(userId)).toBe(1);
    });

    it("keeps the email when it is left out (a page opened before the last change)", async () => {
      const address = email();
      const { userId } = await createUser(
        db,
        auth,
        admin,
        { name: "Tatiana", email: address, role: "sales" },
        deps,
      );
      await updateUser(
        db,
        auth,
        admin,
        { userId, name: "Tatiana Z", phoneNumber: "", locale: "ru" },
        deps,
      );
      expect(await getUser(db, admin, userId)).toMatchObject({ name: "Tatiana Z", email: address });
      expect(await verifications(userId)).toBe(1);
    });

    it("sends a deactivated user no link", async () => {
      const { userId } = await createUser(
        db,
        auth,
        admin,
        { name: "Tatiana", email: email(), role: "sales" },
        deps,
      );
      await deactivateUser(db, admin, { userId, reason: "Left the company" });
      const newAddress = email();
      await change(admin, userId, newAddress);
      expect(await linksTo(newAddress)).toBe(0);
    });

    it("refuses another user's email and changes nothing", async () => {
      const taken = email();
      await createUser(db, auth, admin, { name: "One", email: taken, role: "sales" }, deps);
      const own = email();
      const { userId } = await createUser(
        db,
        auth,
        admin,
        { name: "Two", email: own, role: "sales" },
        deps,
      );
      await expect(change(admin, userId, taken.toUpperCase())).rejects.toMatchObject({
        code: "email_taken",
        errors: [{ path: "email", code: "email_taken" }],
      });
      expect(await getUser(db, admin, userId)).toMatchObject({ name: "Two", email: own });
      expect(await verifications(userId)).toBe(1);
    });

    it("refuses changing one's own email, but not one's own name", async () => {
      const own = (await getUser(db, admin, admin.userId)).email;
      await expect(change(admin, admin.userId, email())).rejects.toMatchObject({
        code: "self_email",
      });
      await change(admin, admin.userId, own);
      expect(await getUser(db, admin, admin.userId)).toMatchObject({ name: "Tatiana", email: own });
    });

    it("lets only a role manager change the email of a Global Admin, a role manager or a payroll holder", async () => {
      const globalId = await createUserRow(db, { role: "global_admin" });
      await withPassword(globalId);
      const globalAdmin = await actorFor(globalId);
      const otherGlobalId = await createUserRow(db, { role: "global_admin" });
      const payrollId = await createUserRow(db, { role: "accounting" });
      await setPermissionOverride(db, globalAdmin, {
        userId: payrollId,
        permission: "payroll.read",
        effect: "grant",
      });

      const roleManagerId = await createUserRow(db, { role: "management" });
      await setPermissionOverride(db, globalAdmin, {
        userId: roleManagerId,
        permission: "identity.role.manage",
        effect: "grant",
      });

      for (const userId of [otherGlobalId, payrollId, roleManagerId]) {
        const before = (await getUser(db, admin, userId)).email;
        await expect(change(admin, userId, email())).rejects.toMatchObject({
          code: "email_locked",
        });
        expect((await getUser(db, admin, userId)).email).toBe(before);
        const newAddress = email();
        await change(globalAdmin, userId, newAddress);
        expect((await getUser(db, admin, userId)).email).toBe(newAddress);
      }
    });
  });

  describe("sending a password reset", () => {
    const resetsTo = (userId: string) =>
      count(sql`SELECT count(*) AS n FROM notifications.delivery
                 WHERE recipient = (SELECT email::text FROM identity."user" WHERE id = ${userId})
                   AND template = 'identity.reset_password'`);
    const audits = (userId: string) =>
      count(sql`SELECT count(*) AS n FROM audit.audit_log
                 WHERE entity_id = ${userId} AND action = 'identity.password_reset.send'`);
    const activeUser = async (role: string) => {
      const id = await createUserRow(db, { role });
      await withPassword(id);
      return id;
    };

    it("emails an active user a one-hour link, audited, and keeps the old password", async () => {
      const userId = await activeUser("accounting");
      await sendPasswordReset(db, auth, admin, { userId }, deps);
      expect(await resetsTo(userId)).toBe(1);
      expect(await audits(userId)).toBe(1);
      const { rows } = await db.execute<{ minutes: number }>(sql`
        SELECT round(extract(epoch FROM expires_at - now()) / 60)::int AS minutes
          FROM identity.verification WHERE value = ${userId}`);
      expect(rows).toEqual([{ minutes: 60 }]);
      expect((await getUser(db, admin, userId)).status).toBe("active");
    });

    it("refuses an invited or deactivated user, oneself and an unknown id", async () => {
      const invited = await createUserRow(db, { role: "sales" });
      const gone = await activeUser("sales");
      await deactivateUser(db, admin, { userId: gone, reason: "Left the company" });
      const cases: [string, string][] = [
        [invited, "password_not_set"],
        [gone, "user_deactivated"],
        [admin.userId, "self_change"],
        [newId(), "not_found"],
      ];
      for (const [userId, code] of cases) {
        await expect(
          sendPasswordReset(db, auth, admin, { userId }, deps),
          code,
        ).rejects.toMatchObject({ code });
        expect(await audits(userId), code).toBe(0);
      }
    });

    it("lets only a role manager reset a Global Admin or a payroll holder", async () => {
      const globalAdmin = await actorFor(await activeUser("global_admin"));
      const otherGlobal = await activeUser("global_admin");
      const payroll = await activeUser("accounting");
      await setPermissionOverride(db, globalAdmin, {
        userId: payroll,
        permission: "payroll.read",
        effect: "grant",
      });
      for (const userId of [otherGlobal, payroll]) {
        await expect(sendPasswordReset(db, auth, admin, { userId }, deps)).rejects.toMatchObject({
          code: "reset_locked",
        });
        expect(await resetsTo(userId)).toBe(0);
        await sendPasswordReset(db, auth, globalAdmin, { userId }, deps);
        expect(await resetsTo(userId)).toBe(1);
      }
    });
  });

  it("lists staff without service accounts, and hides unknown ids", async () => {
    const serviceId = await createUserRow(db, { role: "admin" });
    await db.execute(
      sql`UPDATE identity."user" SET is_service_account = true WHERE id = ${serviceId}`,
    );
    const users = await listUsers(db, admin);
    expect(users.some((u) => u.id === serviceId)).toBe(false);
    expect(users.length).toBeGreaterThan(3);
    await expect(getUser(db, admin, serviceId)).rejects.toMatchObject({ code: "not_found" });
    await expect(getUser(db, admin, newId())).rejects.toMatchObject({ code: "not_found" });
  });

  it("every exported user-admin function refuses an actor without identity.user.manage", async () => {
    const accountant: ActorContext = await actorFor(
      await createUserRow(db, { role: "accounting" }),
    );
    const target = admin.userId;
    const calls: [string, () => Promise<unknown>][] = [
      ["listUsers", () => listUsers(db, accountant)],
      ["getUser", () => getUser(db, accountant, target)],
      [
        "createUser",
        () =>
          createUser(db, auth, accountant, { name: "X Y", email: email(), role: "admin" }, deps),
      ],
      [
        "updateUser",
        () =>
          updateUser(
            db,
            auth,
            accountant,
            {
              userId: target,
              name: "Hacked",
              email: email(),
              phoneNumber: null,
              locale: "ro",
            },
            deps,
          ),
      ],
      ["setUserRole", () => setUserRole(db, accountant, { userId: target, role: "sales" })],
      [
        "setPermissionOverride",
        () =>
          setPermissionOverride(db, accountant, {
            userId: accountant.kind === "user" ? accountant.userId : target,
            permission: "identity.user.manage",
            effect: "grant",
            reason: "self-grant",
          }),
      ],
      [
        "removePermissionOverride",
        () =>
          removePermissionOverride(db, accountant, {
            userId: target,
            permission: "register.read",
            reason: "x y z",
          }),
      ],
      ["deactivateUser", () => deactivateUser(db, accountant, { userId: target, reason: "x y z" })],
      ["reactivateUser", () => reactivateUser(db, accountant, { userId: target })],
      [
        "sendPasswordReset",
        () => sendPasswordReset(db, auth, accountant, { userId: target }, deps),
      ],
      [
        "resendSetPasswordLink",
        () => resendSetPasswordLink(db, auth, accountant, { userId: target }, deps),
      ],
    ];
    const before = await count(sql`SELECT count(*) AS n FROM audit.audit_log`);
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toMatchObject({ code: "forbidden" });
    }
    expect(await count(sql`SELECT count(*) AS n FROM audit.audit_log`)).toBe(before);
  });
});
