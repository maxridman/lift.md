import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * S3 adapter for the documents `ObjectStorage` port (structural: integrations
 * import no module). RustFS locally (ADR-038); production storage is chosen
 * in Phase 5. The bucket is private and created on first use. Only
 * src/composition imports this file.
 *
 * Presigned URLs (ADR-022) are signed for `publicEndpoint`, the address the
 * browser reaches (the app itself may reach the storage by another, internal
 * name). Signing is local: no request goes to the storage. The bucket's CORS
 * rules allow PUT and GET from `corsOrigins` only.
 */
export interface S3StorageOptions {
  endpoint: string;
  /** The storage address as the browser sees it; defaults to `endpoint`. */
  publicEndpoint?: string;
  /** Origins allowed to PUT and GET with presigned URLs (the app's own origin). */
  corsOrigins?: readonly string[];
  /** Called when the bucket refuses the CORS rules; storage keeps working. */
  onCorsError?: (error: unknown) => void;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

const isMissing = (error: unknown) =>
  error instanceof S3ServiceException &&
  (error.$metadata.httpStatusCode === 404 || error.name === "NotFound");

const isUnsatisfiable = (error: unknown) =>
  error instanceof S3ServiceException &&
  (error.$metadata.httpStatusCode === 416 || error.name === "InvalidRange");

export function createS3Storage(options: S3StorageOptions) {
  const credentials = {
    accessKeyId: options.accessKeyId,
    secretAccessKey: options.secretAccessKey,
  };
  const client = new S3Client({
    endpoint: options.endpoint,
    region: options.region,
    forcePathStyle: true,
    credentials,
    // Below the job expiry, so a hung server fails the attempt.
    requestHandler: { requestTimeout: 30_000, connectionTimeout: 5_000 },
    maxAttempts: 3,
  });
  const signer = new S3Client({
    endpoint: options.publicEndpoint ?? options.endpoint,
    region: options.region,
    forcePathStyle: true,
    credentials,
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
      if (options.corsOrigins?.length) {
        // Best effort: a provider without PutBucketCors (or managed CORS)
        // must not take every storage call down; only browser uploads need it.
        await client
          .send(
            new PutBucketCorsCommand({
              Bucket,
              CORSConfiguration: {
                CORSRules: [
                  {
                    AllowedOrigins: [...options.corsOrigins],
                    AllowedMethods: ["PUT", "GET"],
                    AllowedHeaders: ["content-type"],
                    MaxAgeSeconds: 600,
                  },
                ],
              },
            }),
          )
          .catch((error: unknown) => options.onCorsError?.(error));
      }
    })().catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    return ready;
  };

  return {
    bucket: Bucket,
    async put(key: string, body: Uint8Array, contentType: string) {
      await ensureBucket();
      await client.send(
        new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async get(key: string, maxBytes: number) {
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
    async presignPut(
      key: string,
      o: { contentType: string; contentLength: number; expiresInSeconds: number },
    ) {
      // The bucket (and its CORS rules) must exist before the browser uploads.
      await ensureBucket();
      return getSignedUrl(
        signer,
        new PutObjectCommand({
          Bucket,
          Key: key,
          ContentType: o.contentType,
          ContentLength: o.contentLength,
        }),
        {
          expiresIn: o.expiresInSeconds,
          // Signed, so the storage refuses another type or length (checked on RustFS).
          signableHeaders: new Set(["content-type", "content-length"]),
        },
      );
    },
    async presignGet(
      key: string,
      o: { expiresInSeconds: number; contentType: string; contentDisposition: string },
    ) {
      return getSignedUrl(
        signer,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ResponseContentType: o.contentType,
          ResponseContentDisposition: o.contentDisposition,
        }),
        { expiresIn: o.expiresInSeconds },
      );
    },
    async head(key: string) {
      try {
        const result = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return { sizeBytes: result.ContentLength ?? 0 };
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async getStream(key: string): Promise<AsyncIterable<Uint8Array>> {
      const result = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      if (!result.Body) throw new Error("empty object body");
      const reader = result.Body.transformToWebStream().getReader();
      return (async function* () {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            yield value as Uint8Array;
          }
        } finally {
          // Stopping early (a file longer than declared) releases the connection.
          await reader.cancel().catch(() => undefined);
        }
      })();
    },
    /**
     * Bytes `start` to `end` (inclusive) of an object, for the map tiles route
     * (ADR-071). Null when the object is missing or the range starts past its end.
     */
    async getRange(key: string, start: number, end: number) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket, Key: key, Range: `bytes=${start}-${end}` }),
        );
        if (!result.Body) throw new Error("empty object body");
        const total = Number(/\/(\d+)$/.exec(result.ContentRange ?? "")?.[1] ?? NaN);
        const bytes = await result.Body.transformToByteArray();
        return {
          bytes,
          totalBytes: Number.isFinite(total) ? total : bytes.byteLength,
          etag: result.ETag ?? null,
        };
      } catch (error) {
        if (isMissing(error) || isUnsatisfiable(error)) return null;
        throw error;
      }
    },
    async copy(fromKey: string, toKey: string) {
      await client.send(
        new CopyObjectCommand({
          Bucket,
          Key: toKey,
          CopySource: `${Bucket}/${fromKey.split("/").map(encodeURIComponent).join("/")}`,
        }),
      );
    },
    async delete(key: string) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    close: () => {
      client.destroy();
      signer.destroy();
    },
  };
}
