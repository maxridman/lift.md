import { createAspRegisterSource } from "@/integrations/asp/asp-register-source";
import { createGotenbergRenderer } from "@/integrations/gotenberg/gotenberg";
import { createS3Storage } from "@/integrations/s3/s3-storage";
import { createSmtpMailer } from "@/integrations/smtp/smtp-mailer";
import type { ObjectStorage, PdfRenderer } from "@/modules/documents";
import type { RegisterSource } from "@/modules/companydir";
import type { Mailer } from "@/modules/notifications";
import { createSecretBox, parseMasterKeys, type SecretBox } from "@/platform/crypto";
import { type ServerEnv, serverEnv } from "@/platform/env";

/**
 * Wires ports to adapters from the environment (docs/ARCHITECTURE.md
 * section 4.3). The only place that imports src/integrations.
 */
export function mailerFromEnv(env: ServerEnv): Mailer & { close(): void } {
  if (!env.SMTP_URL || !env.MAIL_FROM) throw new Error("SMTP_URL and MAIL_FROM are required");
  return createSmtpMailer({ url: env.SMTP_URL, from: env.MAIL_FROM });
}

export function secretBoxFromEnv(env: ServerEnv): SecretBox {
  if (!env.CREDENTIALS_MASTER_KEY) throw new Error("CREDENTIALS_MASTER_KEY is required");
  return createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY));
}

export function storageFromEnv(env: ServerEnv): ObjectStorage & { close(): void } {
  if (!env.S3_ENDPOINT || !env.S3_ACCESS_KEY || !env.S3_SECRET_KEY) {
    throw new Error("S3_ENDPOINT, S3_ACCESS_KEY and S3_SECRET_KEY are required");
  }
  return createS3Storage({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  });
}

let webStorage: ObjectStorage | undefined;

/** The web process's storage client, created on first use and kept for the process. */
export function appStorage(): ObjectStorage {
  webStorage ??= storageFromEnv(serverEnv());
  return webStorage;
}

export function pdfRendererFromEnv(env: ServerEnv): PdfRenderer {
  if (!env.GOTENBERG_URL) throw new Error("GOTENBERG_URL is required");
  return createGotenbergRenderer({ url: env.GOTENBERG_URL });
}

let webRenderer: PdfRenderer | undefined;

/** The web process's PDF renderer (QR label sheets are a synchronous download). */
export function appPdfRenderer(): PdfRenderer {
  webRenderer ??= pdfRendererFromEnv(serverEnv());
  return webRenderer;
}

/** The ASP open-data page; only its own host may be fetched (ADR-046). */
export function registerSourceFromEnv(env: ServerEnv): RegisterSource {
  return createAspRegisterSource({
    pageUrl: env.ASP_REGISTER_PAGE_URL,
    allowedHosts: [new URL(env.ASP_REGISTER_PAGE_URL).hostname],
  });
}
