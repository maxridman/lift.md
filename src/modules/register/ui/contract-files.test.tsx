import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ShellProvider, ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { ContractFilePreview, ContractFileView } from "../service/contract-files";
import { ContractFilesCard } from "./contract-files-card";
import { ContractFilesImportScreen } from "./contract-files-import-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/import/contract-files",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
const setContractSignedCopyAction = vi.fn(async () => ({ ok: true as const, data: undefined }));
const removeContractFileAction = vi.fn(async () => ({ ok: true as const, data: undefined }));
vi.mock("../actions", () => ({
  attachContractFilesAction: vi.fn(),
  setContractSignedCopyAction: (...a: unknown[]) => setContractSignedCopyAction(...(a as [])),
  removeContractFileAction: (...a: unknown[]) => removeContractFileAction(...(a as [])),
}));

const CONTRACT = { id: "0193b1a0-0000-7000-8000-0000000000c1", number: "708", kind: "servicing" };
const file = (over: Partial<ContractFileView>): ContractFileView => ({
  fileId: "0193b1a0-0000-7000-8000-0000000000f1",
  contractId: CONTRACT.id,
  name: "708 - semnat.pdf",
  mimeType: "application/pdf",
  sizeBytes: 1000,
  signedCopy: true,
  addedAt: "2026-12-22T10:00:00.000Z",
  ...over,
});

function wrap(node: React.ReactNode, permissions: string[] = []) {
  return renderWithIntl(
    <ShellProvider
      initialPrefs={{ v: 1, sidebarCollapsed: false, density: "compact" }}
      permissions={permissions}
    >
      <ToastProvider>{node}</ToastProvider>
    </ShellProvider>,
  );
}

describe("ContractFilesCard", () => {
  it("warns in orange when a live maintenance contract has no file", () => {
    wrap(<ContractFilesCard contract={{ ...CONTRACT, status: "active" }} files={[]} canWrite />);
    expect(screen.getByRole("alert")).toHaveTextContent("Contract file missing");
    expect(screen.getByRole("button", { name: "Add files" })).toBeInTheDocument();
  });

  it("says a draft contract is not in the statements of works", () => {
    wrap(
      <ContractFilesCard
        contract={{ ...CONTRACT, status: "draft" }}
        files={[file({})]}
        canWrite={false}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Not in the statements of works");
    expect(screen.queryByRole("button", { name: "Add files" })).toBeNull();
  });

  it("lists the signed copy and lets a writer unmark and remove a file", async () => {
    const other = file({
      fileId: "0193b1a0-0000-7000-8000-0000000000f2",
      name: "708 - contract.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      signedCopy: false,
    });
    wrap(
      <ContractFilesCard
        contract={{ ...CONTRACT, status: "active" }}
        files={[file({}), other]}
        canWrite
      />,
    );
    const list = screen.getAllByRole("listitem");
    expect(within(list[0]!).getByText("Signed Copy")).toBeInTheDocument();
    expect(within(list[1]!).getByRole("link", { name: "708 - contract.docx" })).toHaveAttribute(
      "href",
      `/api/v1/files/${other.fileId}`,
    );
    await userEvent.click(within(list[0]!).getByRole("button", { name: "Not the signed copy" }));
    expect(setContractSignedCopyAction).toHaveBeenCalledWith({
      contractId: CONTRACT.id,
      fileId: file({}).fileId,
      signed: false,
    });
    await userEvent.click(within(list[1]!).getByRole("button", { name: "Remove" }));
    await userEvent.click(
      within(await screen.findByRole("dialog", { name: "Remove 708 - contract.docx?" })).getByRole(
        "button",
        { name: "Remove" },
      ),
    );
    expect(removeContractFileAction).toHaveBeenCalledWith({
      contractId: CONTRACT.id,
      fileId: other.fileId,
    });
  });

  it("shows no files and no controls to a reader without the files right", () => {
    wrap(<ContractFilesCard contract={{ ...CONTRACT, status: "active" }} files={null} canWrite />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add files" })).toBeNull();
  });
});

describe("ContractFilesImportScreen", () => {
  it("previews dropped names before anything is uploaded", async () => {
    const plan: ContractFilePreview = {
      contracts: 1,
      rows: [
        {
          index: 0,
          name: "708 - semnat.pdf",
          status: "matched",
          number: "708",
          contractId: CONTRACT.id,
          signedCopy: true,
          contractNumber: "708",
          clientName: "APC Ismail 5",
          contractStatus: "active",
        },
        {
          index: 1,
          name: "999 - x.pdf",
          status: "unknown_number",
          number: "999",
          contractId: null,
          signedCopy: false,
          contractNumber: null,
          clientName: null,
          contractStatus: null,
        },
      ],
    };
    const preview = vi.fn(async () => ({ ok: true as const, data: plan }));
    const attach = vi.fn();
    wrap(<ContractFilesImportScreen preview={preview} attach={attach} />, [
      "register.contract.files",
    ]);
    await userEvent.upload(screen.getByTestId("contract-files-input"), [
      new File(["a"], "708 - semnat.pdf", { type: "application/pdf" }),
      new File(["b"], "999 - x.pdf", { type: "application/pdf" }),
    ]);
    expect(preview).toHaveBeenCalledWith({ names: ["708 - semnat.pdf", "999 - x.pdf"] });
    expect(await screen.findByText("1 file for 1 contract; 1 skipped")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Will attach")).toBeInTheDocument();
    expect(within(table).getByText("No such contract")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload and attach 1 files" })).toBeEnabled();
    expect(attach).not.toHaveBeenCalled();
  });
});
