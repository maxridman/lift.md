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
}

/**
 * HTML to PDF (Gotenberg, docs/ARCHITECTURE.md section 3.7). The HTML must be
 * self-contained: no network requests are allowed while rendering.
 */
export interface PdfRenderer {
  render(html: string, options: { paper: "A4" }): Promise<Uint8Array>;
}
