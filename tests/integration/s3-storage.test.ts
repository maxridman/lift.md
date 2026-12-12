import { randomUUID } from "node:crypto";

import { createS3Storage } from "../../src/integrations/s3/s3-storage";

/**
 * The S3 adapter against a real S3 API (RustFS locally, ADR-038). Runs when
 * S3_TEST_ENDPOINT is set, like the Mailpit test: creates its own bucket on
 * first use, round-trips bytes and refuses an object over the read cap.
 */
const endpoint = process.env.S3_TEST_ENDPOINT;
const describeWithS3 = endpoint ? describe : describe.skip;

describeWithS3("S3 object storage adapter", () => {
  const storage = createS3Storage({
    endpoint: endpoint ?? "http://localhost:9000",
    region: "us-east-1",
    bucket: `lift-test-${randomUUID().slice(0, 8)}`,
    accessKeyId: process.env.S3_TEST_ACCESS_KEY ?? "lift-local",
    secretAccessKey: process.env.S3_TEST_SECRET_KEY ?? "lift-local-secret",
    corsOrigins: ["https://ops.example.test"],
  });
  afterAll(() => storage.close());

  it("creates the bucket, stores and reads back bytes", async () => {
    const body = new TextEncoder().encode("registru ✓");
    await storage.put("register/2026/12/a", body, "text/plain");
    expect(await storage.get("register/2026/12/a", 1024)).toEqual(body);
  });

  it("refuses to read an object larger than the cap", async () => {
    await storage.put("register/2026/12/b", new Uint8Array(2048), "application/octet-stream");
    await expect(storage.get("register/2026/12/b", 1024)).rejects.toThrow(/too large/);
  });

  it("fails on a missing object", async () => {
    await expect(storage.get("register/2026/12/missing", 1024)).rejects.toThrow();
  });

  it("a presigned PUT accepts only the signed type and length; head, stream and delete", async () => {
    const body = new TextEncoder().encode("fotografie ✓");
    const url = await storage.presignPut("servicing/2026/12/c", {
      contentType: "image/png",
      contentLength: body.byteLength,
      expiresInSeconds: 60,
    });
    const put = (bytes: Uint8Array, type: string) =>
      fetch(url, {
        method: "PUT",
        body: new Blob([new Uint8Array(bytes)]),
        headers: { "content-type": type },
      });
    expect((await put(new Uint8Array([...body, 1]), "image/png")).status).toBe(403);
    expect((await put(body, "text/html")).status).toBe(403);
    expect((await put(body, "image/png")).status).toBe(200);

    expect(await storage.head("servicing/2026/12/c")).toEqual({ sizeBytes: body.byteLength });
    expect(await storage.head("servicing/2026/12/none")).toBeNull();
    const chunks: Uint8Array[] = [];
    for await (const chunk of await storage.getStream("servicing/2026/12/c")) chunks.push(chunk);
    expect(Buffer.concat(chunks)).toEqual(Buffer.from(body));

    const get = await storage.presignGet("servicing/2026/12/c", {
      expiresInSeconds: 60,
      contentType: "image/png",
      contentDisposition: 'inline; filename="c.png"',
    });
    const read = await fetch(get);
    expect(read.headers.get("content-type")).toBe("image/png");
    expect(read.headers.get("content-disposition")).toBe('inline; filename="c.png"');
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(body);

    await storage.copy("servicing/2026/12/c", "servicing/2026/12/c-final");
    expect(await storage.get("servicing/2026/12/c-final", 1024)).toEqual(body);

    await storage.delete("servicing/2026/12/c");
    expect(await storage.head("servicing/2026/12/c")).toBeNull();
  });

  it("lets only the app's origin use presigned URLs from a browser", async () => {
    const url = await storage.presignPut("servicing/2026/12/d", {
      contentType: "image/png",
      contentLength: 1,
      expiresInSeconds: 60,
    });
    const preflight = (origin: string) =>
      fetch(url, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "PUT",
          "Access-Control-Request-Headers": "content-type",
        },
      });
    const ok = await preflight("https://ops.example.test");
    expect(ok.headers.get("access-control-allow-origin")).toBe("https://ops.example.test");
    const evil = await preflight("https://evil.example.test");
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });
});
