/**
 * In-memory fake for the documents `ObjectStorage` port; `failNext(n)` makes
 * the next n calls throw. Presigned URLs are `fake-s3://` URLs that
 * `upload(url, bytes, contentType)` honours like the real storage: the signed
 * type and length must match, and the URL must not have expired.
 */
export function createFakeStorage(bucket = "lift-test", clock: () => Date = () => new Date()) {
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
    failNext(count: number) {
      failures = count;
    },
    async put(key: string, body: Uint8Array, contentType: string) {
      fail();
      objects.set(key, { body: new Uint8Array(body), contentType });
    },
    async get(key: string, maxBytes: number) {
      fail();
      const found = objects.get(key);
      if (!found) throw new Error("no such object");
      if (found.body.byteLength > maxBytes) throw new Error("object too large");
      return new Uint8Array(found.body);
    },
    async presignPut(
      key: string,
      o: { contentType: string; contentLength: number; expiresInSeconds: number },
    ) {
      fail();
      const url = new URL(`fake-s3://${bucket}/${key}`);
      url.searchParams.set("method", "PUT");
      url.searchParams.set("type", o.contentType);
      url.searchParams.set("length", String(o.contentLength));
      url.searchParams.set("expires", String(clock().getTime() + o.expiresInSeconds * 1000));
      return url.toString();
    },
    async presignGet(
      key: string,
      o: { expiresInSeconds: number; contentType: string; contentDisposition: string },
    ) {
      fail();
      const url = new URL(`fake-s3://${bucket}/${key}`);
      url.searchParams.set("method", "GET");
      url.searchParams.set("type", o.contentType);
      url.searchParams.set("disposition", o.contentDisposition);
      url.searchParams.set("expires", String(clock().getTime() + o.expiresInSeconds * 1000));
      return url.toString();
    },
    async head(key: string) {
      fail();
      const found = objects.get(key);
      return found ? { sizeBytes: found.body.byteLength } : null;
    },
    async getStream(key: string): Promise<AsyncIterable<Uint8Array>> {
      fail();
      const found = objects.get(key);
      if (!found) throw new Error("no such object");
      const body = new Uint8Array(found.body);
      return (async function* () {
        for (let i = 0; i < body.byteLength; i += 64 * 1024) yield body.subarray(i, i + 64 * 1024);
      })();
    },
    async copy(fromKey: string, toKey: string) {
      fail();
      const found = objects.get(fromKey);
      if (!found) throw new Error("no such object");
      objects.set(toKey, { body: new Uint8Array(found.body), contentType: found.contentType });
    },
    async delete(key: string) {
      fail();
      objects.delete(key);
    },
    /** What a browser PUT to a presigned URL does; throws like a 403 on any mismatch. */
    upload(presignedUrl: string, body: Uint8Array, contentType: string) {
      const url = new URL(presignedUrl);
      if (url.protocol !== "fake-s3:" || url.searchParams.get("method") !== "PUT") {
        throw new Error("not a presigned PUT");
      }
      if (Number(url.searchParams.get("expires")) < clock().getTime()) throw new Error("expired");
      if (url.searchParams.get("type") !== contentType) throw new Error("signed type differs");
      if (Number(url.searchParams.get("length")) !== body.byteLength) {
        throw new Error("signed length differs");
      }
      const key = url.pathname.replace(/^\/+/, "");
      objects.set(key, { body: new Uint8Array(body), contentType });
    },
  };
}
