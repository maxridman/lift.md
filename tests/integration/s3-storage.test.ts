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
});
