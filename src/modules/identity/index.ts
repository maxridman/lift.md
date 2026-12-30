/** The identity module's public API (docs/ARCHITECTURE.md section 4.2). */
export {
  BASE_PERMISSIONS,
  GLOBAL_ADMIN,
  PERMISSIONS,
  roleDefaults,
  SENSITIVE_PERMISSIONS,
} from "./catalog";
export { syncCatalog } from "./db/catalog-seed";
export { effectivePermissions, type PermissionOverride } from "./engine/effective";
export {
  actorForOpenSession,
  actorForSession,
  actorOnBehalfOf,
  type SessionLookup,
} from "./service/actor";
export { type Auth, createAuth, DISABLED_AUTH_PATHS } from "./auth/config";
export { currentActor, getAuth } from "./auth/server";
export {
  issueSetPasswordLink,
  PASSWORD_LINK_TOKEN,
  SET_PASSWORD_LINK_HOURS,
} from "./auth/set-password";
export {
  checkSession,
  SESSION_CLASSES,
  type SessionClass,
  sessionPolicy,
} from "./engine/session-policy";
export { type DeviceName, deviceName } from "./engine/user-agent";
export { createFirstAdmin } from "./service/first-admin";
export {
  canSetPhoto,
  getOwnImage,
  readUserPhoto,
  removeUserPhoto,
  setUserPhoto,
} from "./service/photos";
export { forgetTrustedDevices } from "./service/two-factor";
export {
  type ActiveSession,
  canEndSessions,
  endUserSession,
  holdSession,
  listUserSessions,
} from "./service/sessions";
export {
  confirmPhoneCheck,
  getMyCodeSettings,
  type MyCodeSettings,
  PHONE_CHECK_MINUTES,
  phoneCheckCodeSchema,
  sendPhoneCheck,
  switchToEmailCodes,
} from "./service/phone-check";
export {
  getOwnContact,
  listActiveStaff,
  listMailContacts,
  listPermissionHolders,
  listStaff,
  listTeamMembers,
  type StaffContact,
} from "./service/holders";
export {
  createRole,
  deleteRole,
  getOwnRole,
  getRole,
  listRoles,
  type RoleSummary,
  updateRole,
} from "./service/roles";
export {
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
  type UserDetail,
  getOwnEmail,
  getOwnSince,
  userNames,
  type UserListItem,
} from "./service/users";
export {
  deleteSavedView,
  deleteViewSchema,
  getPreferences,
  localeInputSchema,
  saveView,
  saveViewSchema,
  setOwnLocale,
  setShellPreferences,
  setTablePreferences,
  setThemePreference,
  getHomeLayout,
  homeLayoutInputSchema,
  setHomeLayout,
  tablePrefsInputSchema,
  themeInputSchema,
} from "./service/preferences";
export * from "./schemas";
export { runAction } from "./auth/run-action";
export { apiRoute, assistantApiRoute, tilesApiRoute } from "./auth/api-route";
export {
  type TelegramLaunchOutcome,
  telegramSignIn,
  type TelegramSignInDeps,
} from "./auth/telegram-route";
export { linkDeps } from "./auth/server";
