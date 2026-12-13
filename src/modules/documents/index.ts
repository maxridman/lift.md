/** The documents module's public API (docs/ARCHITECTURE.md section 4.2). */
export type { MalwareScanner, ObjectStorage, PdfRenderer, ScanVerdict } from "./ports";
export {
  FILE_VERIFIED,
  RESCAN_QUEUE,
  rescanFiles,
  SCAN_SUBSCRIBER,
  scanFile,
  type ScanOutcome,
} from "./service/scan";
export {
  type AllowedType,
  readStoredFile,
  type ReadFileInput,
  safeOriginalName,
  type StoredFile,
  storeFile,
  type StoreFileInput,
} from "./service/files";
export {
  assertAttachable,
  beginUpload,
  beginUploadSchema,
  type BegunUpload,
  completeUpload,
  contentDisposition,
  describeFiles,
  type FileSummary,
  FILE_UPLOADED,
  type FileAccess,
  fileDownloadUrl,
  fileIdSchema,
  getUpload,
  sweepStaleUploads,
  UPLOAD_LIMITS,
  type UploadPolicy,
  type UploadState,
  type UploadType,
  VERIFY_SUBSCRIBER,
  verifyUpload,
  type VerifyOutcome,
} from "./service/uploads";
