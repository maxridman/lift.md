import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { setMonthlyFeeSchema } from "../schemas";
import { RegisterForm } from "./register-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const UNIT = "0193f1c2-0000-7000-8000-000000000001";

function renderFeeForm(action: (v: unknown) => Promise<unknown>, idempotent = false) {
  const onOpenChange = vi.fn();
  renderWithIntl(
    <ToastProvider>
      <RegisterForm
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

describe("RegisterForm", () => {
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
});
