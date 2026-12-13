/**
 * The shapes the adapter serves. They match companydir's `RegisterSource`
 * port structurally, so this folder doesn't import the module (boundaries);
 * the composition root checks the match at compile time.
 */
export interface RegisterFileInfo {
  url: string;
  etag: string | null;
  lastModified: string | null;
  contentLength: number | null;
}

export interface RegisterSource {
  latest(): Promise<RegisterFileInfo>;
  download(
    info: RegisterFileInfo,
    toPath: string,
    onBytes?: (bytes: number) => void,
  ): Promise<{ sha256: string; bytes: number }>;
}
