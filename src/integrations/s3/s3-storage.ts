import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";

/**
 * S3 adapter for the documents `ObjectStorage` port (structural: integrations
 * import no module). RustFS locally (ADR-038); production storage is chosen
 * in Phase 5. The bucket is private and created on first use. Only
 * src/composition imports this file.
 */
export interface S3StorageOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function createS3Storage(options: S3StorageOptions): {
  bucket: string;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string, maxBytes: number): Promise<Uint8Array>;
  close(): void;
} {
  const client = new S3Client({
    endpoint: options.endpoint,
    region: options.region,
    forcePathStyle: true,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    // Below the job expiry, so a hung server fails the attempt.
    requestHandler: { requestTimeout: 30_000, connectionTimeout: 5_000 },
    maxAttempts: 3,
  });
  const Bucket = options.bucket;
  let ready: Promise<void> | undefined;

  const ensureBucket = () => {
    ready ??= (async () => {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch (error) {
        const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : 0;
        if (status !== 404) throw error;
        await client.send(new CreateBucketCommand({ Bucket }));
      }
    })().catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    return ready;
  };

  return {
    bucket: Bucket,
    async put(key, body, contentType) {
      await ensureBucket();
      await client.send(
        new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async get(key, maxBytes) {
      const result = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      if (!result.Body) throw new Error("empty object body");
      if ((result.ContentLength ?? 0) > maxBytes) {
        result.Body.transformToWebStream()
          .cancel()
          .catch(() => undefined);
        throw new Error("object too large");
      }
      const bytes = await result.Body.transformToByteArray();
      if (bytes.byteLength > maxBytes) throw new Error("object too large");
      return bytes;
    },
    close: () => client.destroy(),
  };
}
