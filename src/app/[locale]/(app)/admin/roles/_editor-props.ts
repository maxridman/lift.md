import { BASE_PERMISSIONS, SENSITIVE_PERMISSIONS } from "@/modules/identity";

/** Catalog facts the role editor needs on every role page. */
export const editorCatalog = {
  base: [...BASE_PERMISSIONS],
  sensitive: [...SENSITIVE_PERMISSIONS],
};
