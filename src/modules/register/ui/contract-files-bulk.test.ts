import {
  type BulkDeps,
  type BulkItem,
  groupByContract,
  runBulkContractUpload,
} from "./contract-files-bulk";

const file = (name: string) => new File(["x"], name, { type: "application/pdf" });
const item = (index: number, contractId: string, signedCopy = false): BulkItem => ({
  index,
  file: file(`${index}.pdf`),
  contractId,
  signedCopy,
});

function deps(overrides: Partial<BulkDeps> = {}) {
  const results = new Map<number, string>();
  const attached: { contractId: string; files: { fileId: string; signedCopy: boolean }[] }[] = [];
  const base: BulkDeps = {
    upload: async (f) => `id-${f.name}`,
    attach: async (contractId, files) => {
      attached.push({ contractId, files });
      return "ok";
    },
    wait: async () => undefined,
    onItem: (index, result) => results.set(index, result),
    ...overrides,
  };
  return { base, results, attached };
}

describe("groupByContract", () => {
  it("keeps the dropped order inside each contract", () => {
    const groups = groupByContract([item(0, "a"), item(1, "b"), item(2, "a")]);
    expect(groups.map((g) => g.map((i) => i.index))).toEqual([[0, 2], [1]]);
  });
});

describe("runBulkContractUpload", () => {
  it("uploads each contract's files and attaches them together, signed copy kept", async () => {
    const { base, results, attached } = deps();
    await runBulkContractUpload(
      [item(0, "a", true), item(1, "a"), item(2, "b")],
      base,
      new AbortController().signal,
    );
    expect([...results.entries()].sort()).toEqual([
      [0, "uploaded"],
      [1, "uploaded"],
      [2, "uploaded"],
    ]);
    expect(attached.find((a) => a.contractId === "a")?.files).toEqual([
      { fileId: "id-0.pdf", signedCopy: true },
      { fileId: "id-1.pdf", signedCopy: false },
    ]);
  });

  it("waits and tries again on 429, and fails other errors at once", async () => {
    let calls = 0;
    const waits: number[] = [];
    const { base, results } = deps({
      upload: async (f) => {
        calls += 1;
        if (f.name === "0.pdf" && calls < 3) throw { problem: { status: 429 } };
        if (f.name === "1.pdf") throw { problem: { status: 415 } };
        return `id-${f.name}`;
      },
      wait: async (ms) => {
        waits.push(ms);
      },
    });
    await runBulkContractUpload([item(0, "a"), item(1, "b")], base, new AbortController().signal);
    expect(results.get(0)).toBe("uploaded");
    expect(results.get(1)).toBe("failed");
    expect(waits.length).toBeGreaterThan(0);
  });

  it("marks a contract's files failed when the attach is refused", async () => {
    const { base, results } = deps({ attach: async () => "failed" });
    await runBulkContractUpload([item(0, "a"), item(1, "a")], base, new AbortController().signal);
    expect([...results.values()]).toEqual(["failed", "failed"]);
  });

  it("stops starting new files once cancelled", async () => {
    const controller = new AbortController();
    const { base, results } = deps({
      upload: async (f) => {
        controller.abort();
        return `id-${f.name}`;
      },
    });
    await runBulkContractUpload([item(0, "a"), item(1, "a")], base, controller.signal);
    expect(results.get(1)).toBeUndefined();
  });

  it("waits and attaches again when the attach is rate limited", async () => {
    let calls = 0;
    const waits: number[] = [];
    const { base, results } = deps({
      attach: async () => (++calls === 1 ? "rate_limited" : "ok"),
      wait: async (ms) => {
        waits.push(ms);
      },
    });
    await runBulkContractUpload([item(0, "a")], base, new AbortController().signal);
    expect(calls).toBe(2);
    expect(waits).toHaveLength(1);
    expect(results.get(0)).toBe("uploaded");
  });

  it("attaches more than 50 files of one contract in batches of 50", async () => {
    const { base, results, attached } = deps();
    const many = Array.from({ length: 51 }, (_, i) => item(i, "a"));
    await runBulkContractUpload(many, base, new AbortController().signal);
    expect(attached.map((a) => a.files.length)).toEqual([50, 1]);
    expect([...results.values()].every((r) => r === "uploaded")).toBe(true);
  });
});
