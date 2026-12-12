/*
 * The register's part of the shell search, for the app frame: `app/` imports
 * module UI from `@/modules/<m>/ui/*` (docs/FRONTEND-ARCHITECTURE.md section 1),
 * never the module's actions file directly.
 */
export { searchRegisterAction } from "../actions";
