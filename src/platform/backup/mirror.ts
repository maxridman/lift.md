/**
 * The files bucket's off-site mirror (Phase 5 plan scope 5). Each object is
 * stored sealed under `files/<key>.sealed`, and copied once, when the mirror
 * lacks it. App objects are write-once (documents keys end in a new UUID v7,
 * documents/service/files.ts and uploads.ts), so there is nothing to refresh,
 * and no timestamps of two providers are compared. Nothing is deleted from the
 * mirror: a file removed by mistake can still be restored.
 */
export interface ListedObject {
  key: string;
  lastModified: Date;
}

export const MIRROR_PREFIX = "files/";
export const SEALED_SUFFIX = ".sealed";

export function mirrorKey(sourceKey: string): string {
  return `${MIRROR_PREFIX}${sourceKey}${SEALED_SUFFIX}`;
}

export function mirrorPlan(
  source: readonly ListedObject[],
  mirror: readonly ListedObject[],
): { source: string; target: string }[] {
  const copied = new Set(mirror.map((o) => o.key));
  return source
    .filter((o) => !copied.has(mirrorKey(o.key)))
    .map((o) => ({ source: o.key, target: mirrorKey(o.key) }));
}
