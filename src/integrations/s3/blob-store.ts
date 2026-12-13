import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { Readable } from "node:stream";

/** Matches the backup job's BlobStore port (src/platform/backup/run.ts). */
export interface S3BlobStore {
  list(prefix: string): Promise<{ key: string; lastModified: Date }[]>;
  get(key: string): Promise<Readable>;
  put(key: string, body: Readable): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface BlobStoreOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Multipart part size; S3 and R2 need at least 5 MiB for every part but the last. */
  partBytes?: number;
}

const DEFAULT_PART_BYTES = 16 * 1024 * 1024;
const MIN_PART_BYTES = 5 * 1024 * 1024;
/** S3 and R2 allow 10,000 parts: 160 GB at 16 MiB, far above this database. */
const MAX_PARTS = 10_000;

/**
 * A plain object store for backups: list, stream down, stream up, delete.
 * Uploads are multipart so a dump of any size streams through a fixed buffer
 * (no length needed up front, no new dependency). A failed upload is aborted,
 * so no half object is left behind and billed.
 */
export function createS3BlobStore(options: BlobStoreOptions): S3BlobStore {
  const partBytes = options.partBytes ?? DEFAULT_PART_BYTES;
  if (partBytes < MIN_PART_BYTES) throw new Error("partBytes must be at least 5 MiB");
  const client = new S3Client({
    endpoint: options.endpoint,
    region: options.region,
    forcePathStyle: true,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    requestHandler: { requestTimeout: 120_000, connectionTimeout: 10_000 },
    maxAttempts: 4,
    // Checksums only where the API requires them: the SDK's default extra
    // checksums are not supported by every S3-compatible store.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = options.bucket;

  return {
    async list(prefix) {
      const out: { key: string; lastModified: Date }[] = [];
      let ContinuationToken: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }),
        );
        for (const item of page.Contents ?? []) {
          if (item.Key) out.push({ key: item.Key, lastModified: item.LastModified ?? new Date(0) });
        }
        ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (ContinuationToken);
      return out;
    },

    async get(key) {
      const result = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      if (!(result.Body instanceof Readable)) throw new Error(`no readable body for ${key}`);
      return result.Body;
    },

    async put(key, body) {
      let UploadId: string | undefined;
      const parts: { ETag: string; PartNumber: number }[] = [];
      const send = async (chunk: Buffer) => {
        const PartNumber = parts.length + 1;
        if (PartNumber > MAX_PARTS) throw new Error(`more than ${MAX_PARTS} parts`);
        const { ETag } = await client.send(
          new UploadPartCommand({ Bucket, Key: key, UploadId, PartNumber, Body: chunk }),
        );
        if (!ETag) throw new Error(`no ETag for part ${PartNumber}`);
        parts.push({ ETag, PartNumber });
      };
      try {
        ({ UploadId } = await client.send(new CreateMultipartUploadCommand({ Bucket, Key: key })));
        if (!UploadId) throw new Error("no multipart upload id");
        let buffered: Buffer[] = [];
        let size = 0;
        for await (const chunk of body as AsyncIterable<Buffer>) {
          buffered.push(chunk);
          size += chunk.length;
          while (size >= partBytes) {
            const all = Buffer.concat(buffered);
            await send(all.subarray(0, partBytes));
            const rest = all.subarray(partBytes);
            buffered = rest.length ? [rest] : [];
            size = rest.length;
          }
        }
        // The last part may be small; an empty stream still uploads one empty part.
        if (size > 0 || parts.length === 0) await send(Buffer.concat(buffered));
        await client.send(
          new CompleteMultipartUploadCommand({
            Bucket,
            Key: key,
            UploadId,
            MultipartUpload: { Parts: parts },
          }),
        );
      } catch (error) {
        // Stop the producer (pg_dump, a download) and drop the uploaded parts.
        body.destroy(error as Error);
        if (UploadId) {
          await client
            .send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId }))
            .catch(() => undefined);
        }
        throw error;
      }
    },

    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
  };
}
