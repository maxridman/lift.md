/**
 * Ports of the documents module (docs/ARCHITECTURE.md section 3.7).
 * src/composition wires the S3 adapter (RustFS locally, ADR-038); tests pass
 * the in-memory fake from src/integrations/s3/fake.ts.
 */
export interface ObjectStorage {
  readonly bucket: string;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Refuses an object larger than `maxBytes` before reading it. */
  get(key: string, maxBytes: number): Promise<Uint8Array>;
  /**
   * A URL the browser can PUT the object to directly (ADR-022). The type and
   * the exact length are signed, so the storage refuses any other body.
   */
  presignPut(
    key: string,
    options: { contentType: string; contentLength: number; expiresInSeconds: number },
  ): Promise<string>;
  /** A short-lived URL to read the object, served with this type and disposition. */
  presignGet(
    key: string,
    options: { expiresInSeconds: number; contentType: string; contentDisposition: string },
  ): Promise<string>;
  /** The object's size, or null when there is no such object. */
  head(key: string): Promise<{ sizeBytes: number } | null>;
  /** The object's bytes as a stream, for files too large to hold in memory. */
  getStream(key: string): Promise<AsyncIterable<Uint8Array>>;
  /** A server-side copy: the target holds the source's bytes as they were at that moment. */
  copy(fromKey: string, toKey: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * HTML to PDF (Gotenberg, docs/ARCHITECTURE.md section 3.7). The HTML must be
 * self-contained: no network requests are allowed while rendering.
 */
export interface PdfRenderer {
  render(html: string, options: { paper: "A4" }): Promise<Uint8Array>;
}

/** What a malware scan of one file found (ADR-023, ADR-063). */
export type ScanVerdict = { status: "clean" } | { status: "infected"; signature: string };

/**
 * Malware scanner (ClamAV's clamd in M5, ADR-063). Reads the bytes once.
 * Throws when it cannot give a verdict (scanner down, a size or scan limit
 * hit, a timeout): a file it could not scan is never treated as clean.
 */
export interface MalwareScanner {
  scan(bytes: AsyncIterable<Uint8Array>): Promise<ScanVerdict>;
}
