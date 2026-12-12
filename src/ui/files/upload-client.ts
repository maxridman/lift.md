/**
 * The browser side of a direct upload (ADR-022, docs/API.md "Files"): hash,
 * begin, PUT straight to the storage with progress, complete, then poll until
 * the worker has checked the file. Each step that talks to the app returns
 * its problem+json body on failure. Tests pass their own transport.
 */
export interface UploadProblem {
  status: number;
  code: string;
}

export type UploadStatus = "pending" | "verified" | "rejected";

export interface UploadTransport {
  sha256(file: Blob): Promise<string>;
  begin(
    body: { purpose: string; originalName: string; sizeBytes: number; sha256: string },
    signal: AbortSignal,
  ): Promise<{ fileId: string; uploadUrl: string; headers: Record<string, string> }>;
  put(
    url: string,
    file: Blob,
    headers: Record<string, string>,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
  ): Promise<void>;
  complete(fileId: string, purpose: string, signal: AbortSignal): Promise<{ status: UploadStatus }>;
  status(fileId: string, purpose: string, signal: AbortSignal): Promise<{ status: UploadStatus }>;
  wait(ms: number): Promise<void>;
}

export class UploadError extends Error {
  constructor(readonly problem: UploadProblem) {
    super(problem.code);
  }
}

async function call<T>(input: string, init: RequestInit & { signal: AbortSignal }): Promise<T> {
  const response = await fetch(input, {
    ...init,
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...init.headers },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code =
      body && typeof body === "object" && "code" in body && typeof body.code === "string"
        ? body.code
        : "internal";
    throw new UploadError({ status: response.status, code });
  }
  return body as T;
}

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The SHA-256 needs the whole file in memory (Web Crypto has no streaming
 * digest) and a secure context: https, or localhost. Up to 200 MB is fine on
 * current phones; a streaming hash is a follow-up if it isn't.
 */
export const browserTransport: UploadTransport = {
  async sha256(file) {
    return hex(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  },
  begin(body, signal) {
    return call("/api/v1/uploads", { method: "POST", body: JSON.stringify(body), signal });
  },
  put(url, file, headers, onProgress, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new UploadError({ status: 0, code: "upload_cancelled" }));
        return;
      }
      const xhr = new XMLHttpRequest();
      const abort = () => xhr.abort();
      const settle = (error?: UploadError) => {
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve();
      };
      xhr.open("PUT", url);
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(event.loaded / event.total);
      };
      xhr.onload = () =>
        settle(
          xhr.status >= 200 && xhr.status < 300
            ? undefined
            : new UploadError({ status: xhr.status, code: "upload_storage_refused" }),
        );
      xhr.onerror = () => settle(new UploadError({ status: 0, code: "upload_network" }));
      xhr.ontimeout = xhr.onerror;
      xhr.onabort = () => settle(new UploadError({ status: 0, code: "upload_cancelled" }));
      signal.addEventListener("abort", abort, { once: true });
      xhr.send(file);
    });
  },
  complete(fileId, purpose, signal) {
    return call(`/api/v1/uploads/${encodeURIComponent(fileId)}/complete`, {
      method: "POST",
      body: JSON.stringify({ purpose }),
      signal,
    });
  },
  status(fileId, purpose, signal) {
    return call(
      `/api/v1/uploads/${encodeURIComponent(fileId)}?purpose=${encodeURIComponent(purpose)}`,
      { signal },
    );
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Runs one upload: verified, or still pending when the check takes longer
 * than the polling (the file can be attached anyway; it is served once
 * verified), or an UploadError (`upload_rejected` when the check failed).
 */
export async function runUpload(
  transport: UploadTransport,
  file: File,
  purpose: string,
  events: {
    onBegun(fileId: string): void;
    onProgress(fraction: number): void;
    onChecking(): void;
  },
  signal: AbortSignal,
): Promise<{ fileId: string; status: "verified" | "pending" }> {
  const stopIfCancelled = () => {
    if (signal.aborted) throw new UploadError({ status: 0, code: "upload_cancelled" });
  };
  const sha256 = await transport.sha256(file);
  stopIfCancelled();
  const begun = await transport.begin(
    { purpose, originalName: file.name, sizeBytes: file.size, sha256 },
    signal,
  );
  stopIfCancelled();
  events.onBegun(begun.fileId);
  await transport.put(begun.uploadUrl, file, begun.headers, events.onProgress, signal);
  stopIfCancelled();
  events.onChecking();
  let { status } = await transport.complete(begun.fileId, purpose, signal);
  // The check reads the whole file: up to about a minute for a 200 MB video.
  for (let attempt = 0; status === "pending" && attempt < 60; attempt += 1) {
    stopIfCancelled();
    await transport.wait(attempt < 5 ? 1000 : 3000);
    ({ status } = await transport.status(begun.fileId, purpose, signal));
  }
  if (status === "rejected") throw new UploadError({ status: 422, code: "upload_rejected" });
  return { fileId: begun.fileId, status };
}
