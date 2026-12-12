/** In-memory fake for the documents `ObjectStorage` port; `failNext(n)` makes the next n calls throw. */
export function createFakeStorage(bucket = "lift-test"): {
  bucket: string;
  objects: Map<string, { body: Uint8Array; contentType: string }>;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string, maxBytes: number): Promise<Uint8Array>;
  failNext(count: number): void;
} {
  let failures = 0;
  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  const fail = () => {
    if (failures > 0) {
      failures -= 1;
      throw new Error("storage unavailable");
    }
  };
  return {
    bucket,
    objects,
    failNext(count) {
      failures = count;
    },
    async put(key, body, contentType) {
      fail();
      objects.set(key, { body: new Uint8Array(body), contentType });
    },
    async get(key, maxBytes) {
      fail();
      const found = objects.get(key);
      if (!found) throw new Error("no such object");
      if (found.body.byteLength > maxBytes) throw new Error("object too large");
      return new Uint8Array(found.body);
    },
  };
}
