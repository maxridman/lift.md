"use server";

import { getDb } from "@/platform/db";

import { getAuth, linkDeps } from "./auth/server";
import { runAction } from "./auth/run-action";
import {
  createRoleSchema,
  createUserSchema,
  deactivateSchema,
  endSessionSchema,
  forgetDevicesSchema,
  overrideSchema,
  removeOverrideSchema,
  roleRefSchema,
  setPhotoSchema,
  setRoleSchema,
  updateRoleSchema,
  updateUserSchema,
  userIdSchema,
} from "./schemas";
import { removeUserPhoto, setUserPhoto } from "./service/photos";
import { createRole, deleteRole, updateRole } from "./service/roles";
import { endUserSession } from "./service/sessions";
import { forgetTrustedDevices } from "./service/two-factor";
import {
  createUser,
  deactivateUser,
  reactivateUser,
  removePermissionOverride,
  resendSetPasswordLink,
  sendPasswordReset,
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
  return runAction(
    raw,
    updateUserSchema,
    (ctx, input) => updateUser(getDb(), getAuth(), ctx, input, linkDeps()),
    { ...USERS, name: "identity.updateUser" },
  );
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

export async function forgetTrustedDevicesAction(raw: unknown) {
  return runAction(
    raw,
    forgetDevicesSchema,
    (ctx, input) => forgetTrustedDevices(getDb(), ctx, input),
    { ...USERS, name: "identity.forgetTrustedDevices" },
  );
}

export async function endUserSessionAction(raw: unknown) {
  return runAction(raw, endSessionSchema, (ctx, input) => endUserSession(getDb(), ctx, input), {
    ...USERS,
    name: "identity.endUserSession",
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

export async function sendPasswordResetAction(raw: unknown) {
  return runAction(
    raw,
    userIdSchema,
    (ctx, input) => sendPasswordReset(getDb(), getAuth(), ctx, input, linkDeps()),
    { ...USERS, name: "identity.sendPasswordReset" },
  );
}

/** Role administration (ADR-045). Each needs identity.role.manage. */
const ROLES = { revalidate: ["/[locale]/admin/roles", "/[locale]/admin/users"] } as const;

export async function createRoleAction(raw: unknown) {
  return runAction(raw, createRoleSchema, (ctx, input) => createRole(getDb(), ctx, input), {
    ...ROLES,
    name: "identity.createRole",
  });
}

export async function updateRoleAction(raw: unknown) {
  return runAction(raw, updateRoleSchema, (ctx, input) => updateRole(getDb(), ctx, input), {
    ...ROLES,
    name: "identity.updateRole",
  });
}

export async function deleteRoleAction(raw: unknown) {
  return runAction(raw, roleRefSchema, (ctx, input) => deleteRole(getDb(), ctx, input), {
    ...ROLES,
    name: "identity.deleteRole",
  });
}

/** Profile photos (ADR-118): one's own, or anyone's for a Global Admin. */
const PHOTOS = { revalidate: ["/[locale]/profile", "/[locale]/admin/users"] } as const;

export async function setUserPhotoAction(raw: unknown) {
  return runAction(raw, setPhotoSchema, (ctx, input) => setUserPhoto(getDb(), ctx, input), {
    ...PHOTOS,
    name: "identity.setUserPhoto",
  });
}

export async function removeUserPhotoAction(raw: unknown) {
  return runAction(raw, userIdSchema, (ctx, input) => removeUserPhoto(getDb(), ctx, input), {
    ...PHOTOS,
    name: "identity.removeUserPhoto",
  });
}
