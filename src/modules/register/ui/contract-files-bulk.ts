/*
 * The bulk upload run of Register > Import > Contract files (ADR-101). No
 * React and no network here: the screen passes `upload` (one file to the
 * documents pipeline) and `attach` (the files of one contract). Contracts go
 * a few at a time and the files of one contract one by one, so a user never
 * has more than a handful of uploads waiting (the documents module allows 30)
 * and the API's per-user limit is spent slowly; an answer of 429 waits and
 * tries the same file (or attach) again. The uploaded files are attached even
 * after Stop, so no upload is left without its contract.
 */

export interface BulkItem {
  /** Position in the dropped list. */
  index: number;
  file: File;
  contractId: string;
  signedCopy: boolean;
}

export type BulkItemResult = "uploaded" | "failed";
/** How an attach ended: done, refused for now by the rate limit, or refused. */
export type AttachOutcome = "ok" | "rate_limited" | "failed";

export interface BulkDeps {
  upload(file: File, signal: AbortSignal): Promise<string>;
  attach(
    contractId: string,
    files: { fileId: string; signedCopy: boolean }[],
  ): Promise<AttachOutcome>;
  wait(ms: number): Promise<void>;
  /** Called as each item ends, so the screen can show the progress. */
  onItem(index: number, result: BulkItemResult): void;
}

/** Contracts handled at once. */
export const CONTRACTS_AT_ONCE = 2;
/** Tries of one file when the server says "too many requests". */
const RATE_LIMIT_TRIES = 6;
const RATE_LIMIT_WAIT_MS = 20_000;
/** The attach service takes at most 50 files at once. */
const ATTACH_BATCH = 50;

function isRateLimited(error: unknown): boolean {
  const problem = (error as { problem?: { status?: number } } | null)?.problem;
  return problem?.status === 429;
}

async function uploadWithRetry(
  deps: BulkDeps,
  file: File,
  signal: AbortSignal,
): Promise<string | null> {
  for (let attempt = 1; attempt <= RATE_LIMIT_TRIES; attempt += 1) {
    try {
      return await deps.upload(file, signal);
    } catch (error) {
      if (signal.aborted || !isRateLimited(error) || attempt === RATE_LIMIT_TRIES) return null;
      await deps.wait(RATE_LIMIT_WAIT_MS);
    }
  }
  return null;
}

/** Groups the items by contract, keeping the dropped order. */
export function groupByContract(items: readonly BulkItem[]): BulkItem[][] {
  const groups = new Map<string, BulkItem[]>();
  for (const item of items) {
    groups.set(item.contractId, [...(groups.get(item.contractId) ?? []), item]);
  }
  return [...groups.values()];
}

async function runContract(deps: BulkDeps, group: BulkItem[], signal: AbortSignal) {
  const uploaded: { item: BulkItem; fileId: string }[] = [];
  for (const item of group) {
    if (signal.aborted) break;
    const fileId = await uploadWithRetry(deps, item.file, signal);
    if (fileId) uploaded.push({ item, fileId });
    else deps.onItem(item.index, "failed");
  }
  for (let i = 0; i < uploaded.length; i += ATTACH_BATCH) {
    const batch = uploaded.slice(i, i + ATTACH_BATCH);
    const ok = await attachWithRetry(
      deps,
      group[0]!.contractId,
      batch.map((u) => ({ fileId: u.fileId, signedCopy: u.item.signedCopy })),
      signal,
    );
    for (const u of batch) deps.onItem(u.item.index, ok ? "uploaded" : "failed");
  }
}

async function attachWithRetry(
  deps: BulkDeps,
  contractId: string,
  files: { fileId: string; signedCopy: boolean }[],
  signal: AbortSignal,
): Promise<boolean> {
  for (let attempt = 1; attempt <= RATE_LIMIT_TRIES; attempt += 1) {
    const outcome = await deps.attach(contractId, files).catch((): AttachOutcome => "failed");
    if (outcome !== "rate_limited") return outcome === "ok";
    if (signal.aborted || attempt === RATE_LIMIT_TRIES) return false;
    await deps.wait(RATE_LIMIT_WAIT_MS);
  }
  return false;
}

/** Uploads and attaches every item; resolves when all have ended (or the run was stopped). */
export async function runBulkContractUpload(
  items: readonly BulkItem[],
  deps: BulkDeps,
  signal: AbortSignal,
): Promise<void> {
  const queue = groupByContract(items);
  const worker = async () => {
    for (let group = queue.shift(); group && !signal.aborted; group = queue.shift()) {
      await runContract(deps, group, signal);
    }
  };
  await Promise.all(Array.from({ length: CONTRACTS_AT_ONCE }, worker));
}
