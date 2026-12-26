/**
 * Says in the page that a person's action was saved (never on a refusal).
 * SchemaFormDrawer and useActionRunner send it by themselves; the on-screen
 * guides (ADR-105) go on when they hear it. It carries no data.
 */
export const SAVED_EVENT = "crm:saved";

export function announceSaved(): void {
  window.dispatchEvent(new Event(SAVED_EVENT));
}
