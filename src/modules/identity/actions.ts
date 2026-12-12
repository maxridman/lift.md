"use server";

import { getDb } from "@/platform/db";

import { getAuth, linkDeps } from "./auth/server";
import { runAction } from "./auth/run-action";
import {
  createUserSchema,
  deactivateSchema,
  overrideSchema,
  removeOverrideSchema,
  setRoleSchema,
  updateUserSchema,
  userIdSchema,
} from "./schemas";
import {
  createUser,
  deactivateUser,
  reactivateUser,
  removePermissionOverride,
  resendSetPasswordLink,
  setPermissionOverride,
  setUserRole,
  updateUser,
} from "./service/users";

/** Server actions for user administration (docs/API.md section 1). Each needs identity.user.manage. */
const USERS = { revalidate: ["/[locale]/admin/users"] } as const;

export async function createUserAction(raw: unknown) {
  return runAction(
    raw,
    createUserSchema,
    (ctx, input) => createUser(getDb(), getAuth(), ctx, input, linkDeps()),
    { ...USERS, name: "identity.createUser" },
  );
}

export async function updateUserAction(raw: unknown) {
  return runAction(raw, updateUserSchema, (ctx, input) => updateUser(getDb(), ctx, input), {
    ...USERS,
    name: "identity.updateUser",
  });
}

export async function setUserRoleAction(raw: unknown) {
  return runAction(raw, setRoleSchema, (ctx, input) => setUserRole(getDb(), ctx, input), {
    ...USERS,
    name: "identity.setUserRole",
  });
}

export async function setPermissionOverrideAction(raw: unknown) {
  return runAction(
    raw,
    overrideSchema,
    (ctx, input) => setPermissionOverride(getDb(), ctx, input),
    { ...USERS, name: "identity.setPermissionOverride" },
  );
}

export async function removePermissionOverrideAction(raw: unknown) {
  return runAction(
    raw,
    removeOverrideSchema,
    (ctx, input) => removePermissionOverride(getDb(), ctx, input),
    { ...USERS, name: "identity.removePermissionOverride" },
  );
}

export async function deactivateUserAction(raw: unknown) {
  return runAction(raw, deactivateSchema, (ctx, input) => deactivateUser(getDb(), ctx, input), {
    ...USERS,
    name: "identity.deactivateUser",
  });
}

export async function reactivateUserAction(raw: unknown) {
  return runAction(raw, userIdSchema, (ctx, input) => reactivateUser(getDb(), ctx, input), {
    ...USERS,
    name: "identity.reactivateUser",
  });
}

export async function resendSetPasswordLinkAction(raw: unknown) {
  return runAction(
    raw,
    userIdSchema,
    (ctx, input) => resendSetPasswordLink(getDb(), getAuth(), ctx, input, linkDeps()),
    { ...USERS, name: "identity.resendSetPasswordLink" },
  );
}
