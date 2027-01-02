import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { phoneNumber, twoFactor } from "better-auth/plugins";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { recordAudit } from "@/modules/audit";
import {
  forgetPushDevices,
  requestAuthEmail,
  requestAuthSms,
  smsAvailable,
} from "@/modules/notifications";
import type { UserActor } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { ClientIpHeader } from "@/platform/http";
import { newId } from "@/platform/ids";
import { E164 } from "@/platform/phone";

import { accountLimitKey, countAccountAttempt } from "../db/account-limit";
import { authUser, selectAuthFacts } from "../db/auth-tables";
import {
  account,
  rateLimit,
  session,
  twoFactor as twoFactorTable,
  verification,
} from "../db/schema";
import {
  confirmPhone,
  deleteUserVerifications,
  ensureTwoFactorRow,
  selectCodeSettings,
} from "../db/two-factor";
import { checkPassword, PASSWORD_MAX, PASSWORD_MIN } from "../engine/password-policy";
import {
  REMEMBER_DEVICE_HEADER,
  SESSION_CLASSES,
  type SessionClass,
  sessionPolicy,
} from "../engine/session-policy";
import { telegramSessionPlugin } from "./telegram-session";

/**
 * Better Auth for lift.md (docs/SECURITY.md section 1, ADR-036/037). Email or
 * phone number plus password; no sign-up, no social login. Roles that
 * require 2FA (REQUIRES_2FA, ADR-068) get no session from the password alone:
 * a 6-digit code goes to the work email through the outbox, and a device can
 * be trusted for 30 days. Users are created by our own identity service, never by
 * Better Auth (the user-create hook refuses). Sessions live in the database;
 * sliding expiry and the idle limit per role are ours (actorForSession), so
 * Better Auth's refresh and cookie cache are off.
 */

/**
 * Where the last sign-in code went, per request, for the send-otp response;
 * `smsBackup`: the code page may offer "send it by SMS".
 */
const codeSentTo = new WeakMap<
  Request,
  { channel: "email" | "sms"; to: string; smsBackup: boolean }
>();

/** "m***@lift.md": enough to recognise the mailbox, not to learn the address. */
export function maskEmail(address: string): string {
  const [local = "", domain = ""] = address.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

/** "••• 23": the last two digits of the phone. */
export function maskPhone(phone: string): string {
  return `••• ${phone.slice(-2)}`;
}

export const RESET_LINK_HOURS = 1;
/** How long an emailed sign-in code works (ADR-068). */
export const TWO_FACTOR_CODE_MINUTES = 5;
/** A trusted device skips the code for this long (ADR-068). */
export const TRUST_DEVICE_DAYS = 30;
/** Wrong codes across all of a user's codes before a 15-minute lockout. */
const TWO_FACTOR_LOCKOUT_FAILURES = 10;

const PER_15_MIN = 15 * 60;
/** Sign-in attempts per account (email or phone) per 15 minutes, whatever the IP. */
export const ACCOUNT_SIGN_IN_LIMIT = 10;
const ACCOUNT_LIMITED_PATHS: Record<string, "email" | "phoneNumber"> = {
  "/sign-in/email": "email",
  "/sign-in/phone-number": "phoneNumber",
};
/** Sign-in codes by SMS per user and hour before codes fall back to email (ADR-069). */
export const SMS_CODES_PER_HOUR = 10;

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
  // Sessions are listed and ended on the user page (audited), never by the
  // browser: these would hand out session tokens and skip the audit log.
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/send-verification-email",
  "/verify-email",
  "/phone-number/send-otp",
  "/phone-number/verify",
  "/phone-number/request-password-reset",
  "/phone-number/reset-password",
  "/phone-number/update",
  // 2FA is switched by the role (a database trigger), never by the user, and
  // only email codes exist for now: no authenticator app, no backup codes.
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/verify-totp",
  "/two-factor/generate-backup-codes",
  "/two-factor/verify-backup-code",
] as const;

export interface AuthDeps {
  db: NodePgDatabase;
  secret: string;
  /** The app's public origin, e.g. https://ops.lift.md. */
  appUrl: string;
  box: SecretBox;
  /** The trusted client-address header (CLIENT_IP_HEADER); x-forwarded-for when left out. */
  ipHeader?: ClientIpHeader;
}

const CLASSES: ReadonlySet<string> = new Set(SESSION_CLASSES);

function actorFor(userId: string, role: string): UserActor {
  return { kind: "user", userId, role, permissions: new Set(), requestId: newId() };
}

/** The session cookie's default lifetime: the 7 days of the office classes. */
const COOKIE_SECONDS = 7 * 24 * 3600;

async function userFacts(db: NodePgDatabase, userId: string) {
  const [row] = await selectAuthFacts(db, userId);
  // A deactivated user or a service account gets no session and no password email.
  return row && CLASSES.has(row.sessionClass) && !row.deactivatedAt && !row.isServiceAccount
    ? {
        role: row.role,
        sessionClass: row.sessionClass as SessionClass,
        locale: row.locale as "ro" | "ru" | "en",
        /** The phone in the CRM: sign-in codes may also go there (ADR-069). */
        phone: row.phone,
      }
    : undefined;
}

/**
 * Marks a password token as sent by SMS to this phone (ADR-069, 2026-12-29).
 * Found again only while the user still has that number, so using the link
 * confirms that phone and no other.
 */
export const smsLinkId = (token: string, phone: string) => `sms-link:${token}:${phone}`;

/** A reset that came through an SMS link, by request: the phone it proves. */
const resetBySms = new WeakMap<Request, string>();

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
      schema: {
        user: authUser,
        session,
        account,
        verification,
        rateLimit,
        twoFactor: twoFactorTable,
      },
    }),
    advanced: {
      database: { generateId: () => newId() },
      cookiePrefix: "lift",
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
      ipAddress: { ipAddressHeaders: [deps.ipHeader ?? "x-forwarded-for"] },
    },
    disabledPaths: [...DISABLED_AUTH_PATHS],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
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
      onPasswordReset: async ({ user: target }, request) => {
        const facts = await userFacts(db, target.id);
        if (!facts) return;
        const smsPhone = request ? resetBySms.get(request) : undefined;
        const actor = actorFor(target.id, facts.role);
        await db.transaction(async (tx) => {
          // The other links (the email beside an SMS, an older invite) end here,
          // with the trusted devices, so a link left in a mailbox can't reset again.
          await deleteUserVerifications(tx, target.id);
          await forgetPushDevices(tx, { userId: target.id });
          const confirmed = smsPhone ? await confirmPhone(tx, target.id, smsPhone) : false;
          await recordAudit(tx, actor, {
            action: "identity.password.set",
            entityType: "user",
            entityId: target.id,
            after: { via: smsPhone ? "sms" : "email" },
          });
          if (confirmed) {
            await recordAudit(tx, actor, {
              action: "identity.phone.confirmed",
              entityType: "user",
              entityId: target.id,
              after: { phoneVerified: true, by: "sms_link" },
            });
          }
        });
      },
    },
    verification: { storeIdentifier: "hashed" },
    session: {
      // The cookie's default lifetime; a longer session gets a longer cookie (hooks.after).
      expiresIn: COOKIE_SECONDS,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      // Set only by our own code (the Telegram session endpoint), never from a request body.
      additionalFields: {
        origin: { type: "string", required: false, defaultValue: "password", input: false },
        remember: { type: "boolean", required: false, defaultValue: false, input: false },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      // Per client address. The whole office signs in from one address, so these
      // stay loose; guessing is held back per account (ACCOUNT_SIGN_IN_LIMIT, the
      // 2FA lockout, SMS_CODES_PER_HOUR). Each allowed request restarts the window.
      customRules: {
        "/sign-in/email": { window: PER_15_MIN, max: 30 },
        "/sign-in/phone-number": { window: PER_15_MIN, max: 30 },
        "/request-password-reset": { window: PER_15_MIN, max: 3 },
        "/reset-password": { window: PER_15_MIN, max: 10 },
        "/two-factor/send-otp": { window: PER_15_MIN, max: 15 },
        "/two-factor/verify-otp": { window: PER_15_MIN, max: 30 },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const field = ctx.path ? ACCOUNT_LIMITED_PATHS[ctx.path] : undefined;
        if (field) {
          const identifier = (ctx.body as Record<string, unknown> | undefined)?.[field];
          if (typeof identifier === "string" && identifier.length > 0 && identifier.length <= 320) {
            const count = await countAccountAttempt(
              db,
              accountLimitKey(identifier),
              PER_15_MIN * 1000,
              Date.now(),
            );
            if (count > ACCOUNT_SIGN_IN_LIMIT) {
              throw new APIError("TOO_MANY_REQUESTS", { message: "Too many attempts" });
            }
          }
        }
        // Signing out ends the pushes on this device too (ADR-119): a shared computer
        // must not go on showing them. An idle session that runs out keeps them.
        if (ctx.path === "/sign-out") {
          const cookie = ctx.context.authCookies.sessionToken;
          const token = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
          const found = token ? await ctx.context.internalAdapter.findSession(token) : null;
          if (found) {
            await forgetPushDevices(db, { userId: found.user.id, sessionId: found.session.id });
          }
        }
        if (ctx.path === "/reset-password") {
          const body = ctx.body as Record<string, unknown> | undefined;
          // Better Auth checks only the length; the rest of ADR-041 is enforced here.
          if (typeof body?.newPassword === "string" && checkPassword(body.newPassword).length > 0) {
            throw new APIError("BAD_REQUEST", {
              message: "Password does not meet the policy",
              code: "PASSWORD_POLICY",
            });
          }
          // A link issued before deactivation must not set a password afterwards.
          // `||` like Better Auth: an empty body token falls back to the query one.
          const token = body?.token || ctx.query?.token;
          if (typeof token === "string" && token.length > 0 && token.length <= 256) {
            const id = `reset-password:${token}`;
            const found = await ctx.context.internalAdapter.findVerificationValue(id);
            if (found && !(await userFacts(db, found.value))) {
              await ctx.context.internalAdapter.deleteVerificationByIdentifier(id);
              throw new APIError("BAD_REQUEST", {
                message: "Invalid token",
                code: "INVALID_TOKEN",
              });
            }
            // A link from an SMS proves the phone it went to, if the user still has it.
            const phone = found ? (await selectCodeSettings(db, found.value))?.phone : null;
            if (phone && ctx.request) {
              const sms = await ctx.context.internalAdapter.findVerificationValue(
                smsLinkId(token, phone),
              );
              if (sms?.value === found?.value) resetBySms.set(ctx.request, phone);
            }
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        // A session longer than the default cookie (field roles, a remembered office
        // device) gets a cookie that lasts as long as the session row, not 7 days.
        const created = ctx.context.newSession;
        if (created) {
          const left = Math.ceil(
            (new Date(created.session.expiresAt).getTime() - Date.now()) / 1000,
          );
          if (left > COOKIE_SECONDS) {
            const cookie = ctx.context.authCookies.sessionToken;
            await ctx.setSignedCookie(cookie.name, created.session.token, ctx.context.secret, {
              ...cookie.attributes,
              maxAge: left,
            });
          }
        }
        // The code page says where the code went (Max 2026-12-14), masked.
        if (ctx.path === "/two-factor/send-otp") {
          const sent = ctx.request ? codeSentTo.get(ctx.request) : undefined;
          return sent ? ctx.json({ status: true, ...sent }) : undefined;
        }
        if (ctx.path !== "/two-factor/verify-otp") return;
        const userId = ctx.context.newSession?.user.id;
        if (!userId) return;
        const facts = await userFacts(db, userId);
        if (!facts) return;
        await db.transaction((tx) =>
          recordAudit(tx, actorFor(userId, facts.role), {
            action: "identity.two_factor.passed",
            entityType: "user",
            entityId: userId,
          }),
        );
      }),
    },
    databaseHooks: {
      user: {
        // Users come from identity's own service (role, locale, audit), never from Better Auth.
        create: { before: async () => false },
      },
      session: {
        create: {
          before: async (data, ctx) => {
            const facts = await userFacts(db, data.userId);
            if (!facts) return false;
            const origin =
              (data as { origin?: unknown }).origin === "telegram" ? "telegram" : "password";
            // The login form's "Remember this device for 30 days" (Max 2026-12-19).
            // Kept only where it changes anything: a plain office role's password sign-in.
            const headers = ctx?.headers ?? ctx?.request?.headers;
            const remember =
              origin === "password" &&
              facts.sessionClass === "office" &&
              headers?.get(REMEMBER_DEVICE_HEADER) === "1";
            const { lifetimeMs } = sessionPolicy(facts.sessionClass, origin, remember);
            return {
              data: { ...data, origin, remember, expiresAt: new Date(Date.now() + lifetimeMs) },
            };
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
      twoFactor({
        // The sign-in waits up to 10 minutes for its code.
        twoFactorCookieMaxAge: 600,
        trustDeviceMaxAge: TRUST_DEVICE_DAYS * 24 * 3600,
        accountLockout: { maxFailedAttempts: TWO_FACTOR_LOCKOUT_FAILURES, durationSeconds: 900 },
        totpOptions: { disable: true },
        otpOptions: {
          period: TWO_FACTOR_CODE_MINUTES,
          storeOTP: "hashed",
          allowedAttempts: 5,
          // Sealed into a delivery and sent by the worker (ADR-039); never sent in the request.
          // By email (Max 2026-12-14: email is the default). By SMS only when the code
          // page asks `?via=sms` ("No email code?"), an admin entered the user's phone
          // (it need not be confirmed, Max 2027-01-02) and an sms.md account is saved.
          sendOTP: async ({ user: target, otp }, request) => {
            const facts = await userFacts(db, target.id);
            if (!facts) return;
            const wantSms = (request?.query as { via?: unknown } | undefined)?.via === "sms";
            // Better Auth answers a signed-in user here too; each SMS is paid, so only a
            // sign-in waiting for its code may ask for one.
            const signedIn = Boolean(
              (request as { context?: { session?: unknown } } | undefined)?.context?.session,
            );
            const smsBackup = !signedIn && Boolean(facts.phone) && (await smsAvailable(db));
            // At most SMS_CODES_PER_HOUR codes by SMS per user (each one is paid; a stolen
            // password must not become a stream of SMS); past that the code goes by email.
            const phone =
              wantSms &&
              smsBackup &&
              (await countAccountAttempt(db, `sms:${target.id}`, 3600 * 1000, Date.now())) <=
                SMS_CODES_PER_HOUR
                ? facts.phone
                : null;
            const req = (request as { request?: Request } | undefined)?.request;
            if (req) {
              codeSentTo.set(
                req,
                phone
                  ? { channel: "sms", to: maskPhone(phone), smsBackup }
                  : { channel: "email", to: maskEmail(target.email), smsBackup },
              );
            }
            await db.transaction(async (tx) => {
              await ensureTwoFactorRow(tx, target.id);
              const code = {
                locale: facts.locale,
                code: otp,
                minutes: TWO_FACTOR_CODE_MINUTES,
              } as const;
              if (phone) {
                await requestAuthSms(
                  tx,
                  null,
                  { template: "identity.two_factor_code", recipient: phone, ...code },
                  deps.box,
                );
              } else {
                await requestAuthEmail(
                  tx,
                  null,
                  { template: "identity.two_factor_code", recipient: target.email, ...code },
                  deps.box,
                );
              }
              await recordAudit(tx, actorFor(target.id, facts.role), {
                action: "identity.two_factor.code_sent",
                entityType: "user",
                entityId: target.id,
                after: { channel: phone ? "sms" : "email" },
              });
            });
          },
        },
      }),
      telegramSessionPlugin(db),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
