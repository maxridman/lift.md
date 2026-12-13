/**
 * Ports of the company directory (docs/ARCHITECTURE.md section 4.3). The
 * HTTP adapter lives in src/integrations/asp; tests use the file fake.
 */
export interface RegisterFileInfo {
  url: string;
  etag: string | null;
  lastModified: string | null;
  contentLength: number | null;
}

export interface RegisterSource {
  /** Finds the newest file on the ASP open-data page (no download). */
  latest(): Promise<RegisterFileInfo>;
  /**
   * Downloads it to `toPath` (size-capped) and returns its sha256. The
   * caller deletes the file afterwards.
   */
  download(info: RegisterFileInfo, toPath: string): Promise<{ sha256: string; bytes: number }>;
}
