import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { phoneNumber } from "better-auth/plugins";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { recordAudit } from "@/modules/audit";
import { requestAuthEmail } from "@/modules/notifications";
import { ROLE_CODES, type RoleCode, type UserActor } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import { newId } from "@/platform/ids";

import { authUser, selectAuthFacts } from "../db/auth-tables";
import { account, rateLimit, session, verification } from "../db/schema";
import { sessionPolicy } from "../engine/session-policy";

/**
 * Better Auth for lift.md (docs/SECURITY.md section 1, ADR-036/037). Email or
 * phone number plus password; no sign-up, no social login, no 2FA in the
 * first version. Users are created by our own identity service, never by
 * Better Auth (the user-create hook refuses). Sessions live in the database;
 * sliding expiry and the idle limit per role are ours (actorForSession), so
 * Better Auth's refresh and cookie cache are off.
 */
export const RESET_LINK_HOURS = 1;

const PER_15_MIN = 15 * 60;
const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Endpoints we never expose: sign-up, self-service account changes, phone OTP (no SMS). */
export const DISABLED_AUTH_PATHS = [
  "/sign-up/email",
  "/update-user",
  "/change-email",
  "/change-password",
  "/delete-user",
  "/delete-user/callback",
  "/link-social",
  "/unlink-account",
  "/list-accounts",
  "/send-verification-email",
  "/verify-email",
  "/phone-number/send-otp",
  "/phone-number/verify",
  "/phone-number/request-password-reset",
  "/phone-number/reset-password",
  "/phone-number/update",
] as const;

export interface AuthDeps {
  db: NodePgDatabase;
  secret: string;
  /** The app's public origin, e.g. https://ops.lift.md. */
  appUrl: string;
  box: SecretBox;
}

const ROLES: ReadonlySet<string> = new Set(ROLE_CODES);

async function userFacts(db: NodePgDatabase, userId: string) {
  const [row] = await selectAuthFacts(db, userId);
  // A deactivated user or a service account gets no session and no password email.
  return row && ROLES.has(row.role) && !row.deactivatedAt && !row.isServiceAccount
    ? { role: row.role as RoleCode, locale: row.locale as "ro" | "ru" | "en" }
    : undefined;
}

/** The link in a set-password or reset email: our own page, never Better Auth's GET redirect. */
export function passwordLink(appUrl: string, locale: string, token: string): string {
  const url = new URL(`/${locale}/reset-password`, appUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

export function createAuth(deps: AuthDeps) {
  const { db } = deps;
  const secure = new URL(deps.appUrl).protocol === "https:";
  return betterAuth({
    appName: "lift.md Operations",
    baseURL: deps.appUrl,
    basePath: "/api/auth",
    secret: deps.secret,
    trustedOrigins: [new URL(deps.appUrl).origin],
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user: authUser, session, account, verification, rateLimit },
    }),
    advanced: {
      database: { generateId: () => newId() },
      cookiePrefix: "lift",
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    disabledPaths: [...DISABLED_AUTH_PATHS],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: RESET_LINK_HOURS * 3600,
      revokeSessionsOnPasswordReset: true,
      // The link is sealed into a delivery and sent by the worker (ADR-039).
      sendResetPassword: async ({ user: target, token }) => {
        const facts = await userFacts(db, target.id);
        if (!facts) return;
        await db.transaction((tx) =>
          requestAuthEmail(
            tx,
            null,
            {
              template: "identity.reset_password",
              recipient: target.email,
              locale: facts.locale,
              link: passwordLink(deps.appUrl, facts.locale, token),
              hours: RESET_LINK_HOURS,
            },
            deps.box,
          ),
        );
      },
      onPasswordReset: async ({ user: target }) => {
        const facts = await userFacts(db, target.id);
        if (!facts) return;
        const actor: UserActor = {
          kind: "user",
          userId: target.id,
          role: facts.role,
          permissions: new Set(),
          requestId: newId(),
        };
        await db.transaction((tx) =>
          recordAudit(tx, actor, {
            action: "identity.password.set",
            entityType: "user",
            entityId: target.id,
          }),
        );
      },
    },
    verification: { storeIdentifier: "hashed" },
    session: {
      expiresIn: 7 * 24 * 3600,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: PER_15_MIN, max: 5 },
        "/sign-in/phone-number": { window: PER_15_MIN, max: 5 },
        "/request-password-reset": { window: PER_15_MIN, max: 3 },
        "/reset-password": { window: PER_15_MIN, max: 10 },
      },
    },
    databaseHooks: {
      user: {
        // Users come from identity's own service (role, locale, audit), never from Better Auth.
        create: { before: async () => false },
      },
      session: {
        create: {
          before: async (data) => {
            const facts = await userFacts(db, data.userId);
            if (!facts) return false;
            const { lifetimeMs } = sessionPolicy(facts.role);
            return { data: { ...data, expiresAt: new Date(Date.now() + lifetimeMs) } };
          },
        },
      },
    },
    plugins: [
      phoneNumber({
        requireVerification: false,
        phoneNumberValidator: (value) => E164.test(value),
        sendOTP: () => {
          throw new Error("SMS is not available");
        },
      }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
