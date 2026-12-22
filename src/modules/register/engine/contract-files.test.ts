import {
  contractNumberKey,
  type ContractFileTarget,
  numberFromFileName,
  planContractFileUpload,
} from "./contract-files";

const target = (
  contractId: string,
  number: string,
  fileNames: string[] = [],
  hasSignedCopy = false,
): ContractFileTarget => ({ contractId, number, fileNames, hasSignedCopy });

describe("numberFromFileName", () => {
  it.each([
    ["708 - APC Ismail 5.pdf", "708"],
    ["526_2 - Asociatia.docx", "526/2"],
    ["723_90_23-S - Firma.pdf", "723/90/23-S"],
    ["820.pdf", "820"],
    ["  311 - x.pdf", "311"],
    ["Contract fara numar.pdf", null],
    ["- 708.pdf", null],
    ["DEMO_S-0002 - Asociatia.pdf", "DEMO/S-0002"],
    ["Contract nou.pdf", null],
    ["261 _2 - Asociatia.pdf", "261/2"],
  ])("%s -> %s", (name, expected) => {
    expect(numberFromFileName(name)).toBe(expected);
  });
});

describe("contractNumberKey", () => {
  it("ignores spaces around slashes and letter case", () => {
    expect(contractNumberKey(" 261 /2 ")).toBe("261/2");
    expect(contractNumberKey("723/90/23-S")).toBe(contractNumberKey("723 / 90 / 23-s"));
  });
});

describe("planContractFileUpload", () => {
  it("matches files to contracts by the leading number", () => {
    const plan = planContractFileUpload(
      ["708 - A.pdf", "708 - A.docx", "261_2 - B.pdf", "999 - C.pdf", "scan.jpg"],
      [target("c1", "708"), target("c2", "261 /2")],
    );
    expect(plan.rows.map((r) => [r.status, r.contractId])).toEqual([
      ["matched", "c1"],
      ["matched", "c1"],
      ["matched", "c2"],
      ["unknown_number", null],
      ["no_number", null],
    ]);
    expect(plan.contracts).toBe(2);
  });

  it("keeps the -2 suffix the import gives a reused number apart", () => {
    const plan = planContractFileUpload(
      ["412-2 - Doi.pdf", "412 - Unu.pdf"],
      [target("a", "412"), target("b", "412-2")],
    );
    expect(plan.rows.map((r) => r.contractId)).toEqual(["b", "a"]);
  });

  it("skips a file the contract already has and a repeat in the same drop", () => {
    const plan = planContractFileUpload(
      ["708 - A.pdf", "708 - B.pdf", "708 - b.PDF"],
      [target("c1", "708", ["708 - a.pdf"])],
    );
    expect(plan.rows.map((r) => r.status)).toEqual([
      "already_attached",
      "matched",
      "duplicate_in_batch",
    ]);
    expect(plan.contracts).toBe(1);
  });

  it("never takes an unsigned PDF for the signed copy", () => {
    const plan = planContractFileUpload(
      ["708 - nesemnat.pdf", "311 - unsigned.pdf", "820 - неподписан.pdf"],
      [target("c1", "708"), target("c2", "311"), target("c3", "820")],
    );
    expect(plan.rows.map((r) => r.signedCopy)).toEqual([false, false, false]);
  });

  it("refuses a number two contracts share once spaces and case are ignored", () => {
    const plan = planContractFileUpload(
      ["261_2 - x.pdf", "708 - y.pdf"],
      [target("c1", "261/2"), target("c2", "261 /2"), target("c3", "708")],
    );
    expect(plan.rows.map((r) => [r.status, r.contractId])).toEqual([
      ["ambiguous_number", null],
      ["matched", "c3"],
    ]);
  });

  it("marks one signed PDF per contract as the signed copy", () => {
    const plan = planContractFileUpload(
      ["708 - semnat.pdf", "708 - semnat 2.pdf", "708 - semnat.docx", "311 - Signed.pdf"],
      [target("c1", "708"), target("c2", "311", [], true)],
    );
    expect(plan.rows.map((r) => r.signedCopy)).toEqual([true, false, false, false]);
  });

  it("reports nothing to attach for an empty drop", () => {
    expect(planContractFileUpload([], [target("c1", "1")])).toEqual({ rows: [], contracts: 0 });
  });
});
