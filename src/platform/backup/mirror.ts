/**
 * The files bucket's off-site mirror (Phase 5 plan scope 5). Each object is
 * stored sealed under `files/<key>.sealed`; one is copied when the mirror
 * lacks it or holds a copy older than the source. Nothing is deleted from the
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
  const copies = new Map(mirror.map((o) => [o.key, o.lastModified.getTime()]));
  return source
    .filter((o) => {
      const copied = copies.get(mirrorKey(o.key));
      return copied === undefined || copied < o.lastModified.getTime();
    })
    .map((o) => ({ source: o.key, target: mirrorKey(o.key) }));
}
