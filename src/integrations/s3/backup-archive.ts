import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * The off-site backup archive, read-only (ADR-096): structural match for the
 * backups module's `BackupArchive` port. Only src/composition imports it. The
 * token it is given can read and list the bucket, nothing else. Signing is
 * local; the browser downloads straight from the archive.
 */
export interface BackupArchiveOptions {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  /** Lifetime of a download link. */
  linkSeconds?: number;
}

const LINK_SECONDS = 300;

export function createS3BackupArchive(options: BackupArchiveOptions) {
  const client = new S3Client({
    endpoint: options.endpoint,
    region: "auto",
    forcePathStyle: true,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    requestHandler: { requestTimeout: 15_000, connectionTimeout: 5_000 },
    maxAttempts: 2,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = options.bucket;
  return {
    prefix: options.prefix,
    async listDumps() {
      const out: { key: string; size: number; lastModified: Date }[] = [];
      let ContinuationToken: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket, Prefix: `${options.prefix}/db/`, ContinuationToken }),
        );
        for (const item of page.Contents ?? []) {
          if (!item.Key) continue;
          out.push({
            key: item.Key,
            size: item.Size ?? 0,
            lastModified: item.LastModified ?? new Date(0),
          });
        }
        ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (ContinuationToken);
      return out;
    },
    downloadUrl(key: string) {
      const name = key.split("/").at(-1) ?? "backup.dump.sealed";
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ResponseContentDisposition: `attachment; filename="${name}"`,
        }),
        { expiresIn: options.linkSeconds ?? LINK_SECONDS },
      );
    },
  };
}
