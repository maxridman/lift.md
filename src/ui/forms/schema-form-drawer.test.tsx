import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { z } from "zod";

import { baniSchema } from "@/platform/money/schema";

import { renderWithIntl } from "../../../tests/utils/render";
import type { UploadTransport } from "../files/upload-client";
import { ToastProvider } from "../primitives/toast";
import { SchemaFormDrawer } from "./schema-form-drawer";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const setMonthlyFeeSchema = z.object({
  contractUnitId: z.uuid(),
  fromMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  monthlyFeeBani: baniSchema,
});

const UNIT = "0193f1c2-0000-7000-8000-000000000001";

function renderFeeForm(action: (v: unknown) => Promise<unknown>, idempotent = false) {
  const onOpenChange = vi.fn();
  renderWithIntl(
    <ToastProvider>
      <SchemaFormDrawer
        open
        onOpenChange={onOpenChange}
        formId="fee"
        title="Set fee"
        schema={setMonthlyFeeSchema}
        defaults={{ contractUnitId: UNIT, fromMonth: "2026-12", monthlyFeeBani: null }}
        fields={[
          { name: "fromMonth", label: "From month", kind: "month", required: true },
          { name: "monthlyFeeBani", label: "Monthly fee", kind: "money", required: true },
        ]}
        action={action as never}
        success="Fee saved"
        idempotent={idempotent}
      />
    </ToastProvider>,
  );
  return { onOpenChange };
}

describe("SchemaFormDrawer", () => {
  it('sends "1 234,56" as 123456 bani with the hidden id', async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    const { onOpenChange } = renderFeeForm(action);
    await userEvent.type(await screen.findByRole("textbox", { name: /Monthly fee/ }), "1 234,56");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith({
      contractUnitId: UNIT,
      fromMonth: "2026-12",
      monthlyFeeBani: 123456n,
    });
    expect((await screen.findAllByText("Fee saved")).length).toBeGreaterThan(0);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("puts a problem's field error on that field and stays open", async () => {
    const action = vi.fn().mockResolvedValue({
      ok: false,
      problem: {
        type: "about:blank",
        title: "Conflict",
        status: 409,
        code: "fee_overlap",
        errors: [{ path: "fromMonth", code: "outside_coverage" }],
      },
    });
    const { onOpenChange } = renderFeeForm(action);
    await userEvent.type(await screen.findByRole("textbox", { name: /Monthly fee/ }), "100");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("The month must fall inside the elevator's coverage."),
    ).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("says the page is out of date when the server no longer knows the action", async () => {
    const action = vi
      .fn()
      .mockRejectedValue(
        new Error('Server Action "40fb86" was not found on the server. Read more: ...'),
      );
    const { onOpenChange } = renderFeeForm(action);
    await userEvent.type(await screen.findByRole("textbox", { name: /Monthly fee/ }), "100");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      (await screen.findAllByText("The CRM was updated. Reload the page and try again.")).length,
    ).toBeGreaterThan(0);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("shows a connection error when the action call itself fails", async () => {
    const action = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { onOpenChange } = renderFeeForm(action);
    await userEvent.type(await screen.findByRole("textbox", { name: /Monthly fee/ }), "100");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      (await screen.findAllByText("Couldn't reach the server. Check the connection and try again."))
        .length,
    ).toBeGreaterThan(0);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("refuses an empty fee before calling the server", async () => {
    const action = vi.fn();
    renderFeeForm(action);
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await screen.findAllByRole("alert").catch(() => undefined);
    expect(action).not.toHaveBeenCalled();
  });

  it("sends one idempotency key per submission: kept for a retry after a refusal", async () => {
    const refusal = {
      ok: false,
      problem: { type: "about:blank", title: "Conflict", status: 409, code: "fee_overlap" },
    };
    const action = vi
      .fn()
      .mockResolvedValueOnce(refusal)
      .mockResolvedValueOnce({ ok: true, data: null });
    renderFeeForm(action, true);
    await userEvent.type(await screen.findByRole("textbox", { name: /Monthly fee/ }), "100");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    const keys = action.mock.calls.map(([v]) => (v as { idempotencyKey: string }).idempotencyKey);
    expect(keys[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(keys[1]).toBe(keys[0]);
  });

  it("sends the ids of uploaded files and waits for uploads still running", async () => {
    let finish: () => void = () => undefined;
    const putDone = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const transport: UploadTransport = {
      sha256: vi.fn(async () => "a".repeat(64)),
      begin: vi.fn(async () => ({
        fileId: "0193f1c2-0000-7000-8000-0000000000f1",
        uploadUrl: "https://s3.test/u1",
        headers: {},
      })),
      put: vi.fn(async () => putDone),
      complete: vi.fn(async () => ({ status: "verified" as const })),
      status: vi.fn(async () => ({ status: "verified" as const })),
      wait: vi.fn(async () => undefined),
    };
    const action = vi.fn().mockResolvedValue({ ok: true, data: null });
    renderWithIntl(
      <ToastProvider>
        <SchemaFormDrawer
          open
          onOpenChange={vi.fn()}
          formId="visit"
          title="Visit"
          schema={z.object({ note: z.string(), fileIds: z.array(z.uuid()) })}
          defaults={{ note: "", fileIds: [] }}
          fields={[
            { name: "note", label: "Note" },
            {
              name: "fileIds",
              label: "Photos",
              kind: "files",
              upload: { purpose: "servicing.media", accept: "image/*", transport },
            },
          ]}
          action={action}
          success="Saved"
        />
      </ToastProvider>,
    );
    const input = await screen.findByTestId("file-uploader-input");
    await userEvent.upload(
      input as HTMLInputElement,
      new File([new Uint8Array(8)], "a.png", { type: "image/png" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Wait for the files to finish uploading")).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(transport.complete).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith({
        note: "",
        fileIds: ["0193f1c2-0000-7000-8000-0000000000f1"],
      }),
    );
  });
});
