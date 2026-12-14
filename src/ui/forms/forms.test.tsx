import { zodResolver } from "@hookform/resolvers/zod";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { renderWithIntl } from "../../../tests/utils/render";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";
import { ConfirmDialog } from "./confirm-dialog";
import { FormDrawer } from "./form-drawer";
import { isValidRange } from "./date-range-picker";
import { DateInput, toIsoDate } from "./date-input";
import { Form, FormField } from "./form";
import { MoneyInput } from "./money-input";
import { shouldInterceptClick } from "./unsaved-changes-guard";
import { decodeMessage, encodeMessage, issueToMessage, zodErrorMap } from "./zod-messages";

describe("zod messages", () => {
  it("maps built-in issues to keys with values", () => {
    expect(issueToMessage({ code: "too_small", origin: "string", minimum: 1 })).toEqual({
      key: "errors.required",
    });
    expect(issueToMessage({ code: "too_small", origin: "string", minimum: 5 })).toEqual({
      key: "errors.tooShort",
      values: { min: 5 },
    });
    expect(issueToMessage({ code: "too_big", origin: "string", maximum: 10 }).key).toBe(
      "errors.tooLong",
    );
    expect(issueToMessage({ code: "invalid_type", input: undefined }).key).toBe("errors.required");
    expect(issueToMessage({ code: "invalid_format", format: "email" }).key).toBe("errors.email");
    expect(issueToMessage({ code: "custom" }).key).toBe("errors.invalid");
  });

  it("round-trips encoded refs and accepts bare keys and plain text", () => {
    expect(decodeMessage(encodeMessage({ key: "errors.tooBig", values: { max: 3 } }))).toEqual({
      key: "errors.tooBig",
      values: { max: 3 },
    });
    expect(decodeMessage("errors.idno")).toEqual({ key: "errors.idno" });
    expect(decodeMessage("Server said no")).toEqual({ text: "Server said no" });
    expect(decodeMessage("i18n:{broken")).toEqual({ text: "i18n:{broken" });
    expect(decodeMessage(undefined)).toBeNull();
  });
});

const schema = z.object({
  name: z.string().min(2),
  idno: z.string().regex(/^\d{13}$/, { error: "errors.idno" }),
});

function ClientForm({ onSubmit }: { onSubmit: (v: z.infer<typeof schema>) => void }) {
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    defaultValues: { name: "", idno: "" },
  });
  return (
    <Form form={form} onSubmit={onSubmit}>
      <FormField<z.infer<typeof schema>, "name">
        name="name"
        label="Name"
        required
        render={({ invalid, ...f }) => <Input {...f} invalid={invalid} />}
      />
      <FormField<z.infer<typeof schema>, "idno">
        name="idno"
        label="IDNO"
        render={({ invalid, ...f }) => <Input {...f} invalid={invalid} />}
      />
      <Button type="submit">Save</Button>
    </Form>
  );
}

describe("Form and FormField", () => {
  it("shows translated validation errors and submits valid data", async () => {
    const onSubmit = vi.fn();
    renderWithIntl(<ClientForm onSubmit={onSubmit} />);
    await userEvent.type(screen.getByRole("textbox", { name: /Name/ }), "A");
    await userEvent.type(screen.getByRole("textbox", { name: /IDNO/ }), "123");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("At least 2 characters")).toBeInTheDocument();
    expect(screen.getByText("IDNO has 13 digits")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /IDNO/ })).toHaveAttribute("aria-invalid", "true");
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(screen.getByRole("textbox", { name: /Name/ }), "pa Termo");
    await userEvent.clear(screen.getByRole("textbox", { name: /IDNO/ }));
    await userEvent.type(screen.getByRole("textbox", { name: /IDNO/ }), "1003600012345");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        { name: "Apa Termo", idno: "1003600012345" },
        expect.anything(),
      ),
    );
  });
});

describe("MoneyInput", () => {
  it("parses on blur to bani and reformats", async () => {
    const onChange = vi.fn();
    renderWithIntl(<MoneyInput aria-label="Fee" value={null} onChange={onChange} />);
    const input = screen.getByRole("textbox", { name: "Fee" });
    await userEvent.type(input, "1234,5");
    await userEvent.tab();
    expect(onChange).toHaveBeenCalledWith(123450n);
  });

  it("reports unparseable and negative input instead of emitting", async () => {
    const onChange = vi.fn();
    const onInvalidText = vi.fn();
    renderWithIntl(
      <MoneyInput
        aria-label="Fee"
        value={null}
        onChange={onChange}
        onInvalidText={onInvalidText}
      />,
    );
    const input = screen.getByRole("textbox", { name: "Fee" });
    await userEvent.type(input, "-5");
    await userEvent.tab();
    expect(onInvalidText).toHaveBeenCalledWith("-5");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows the formatted value when not focused and empties to null", async () => {
    const onChange = vi.fn();
    renderWithIntl(<MoneyInput aria-label="Fee" value={150000n} onChange={onChange} />);
    const input = screen.getByRole("textbox", { name: "Fee" });
    expect(input).toHaveValue("1 500,00");
    await userEvent.clear(input);
    await userEvent.tab();
    expect(onChange).toHaveBeenCalledWith(null);
  });
});

describe("date helpers", () => {
  it("toIsoDate uses local calendar fields", () => {
    expect(toIsoDate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
  it("isValidRange enforces to > from and open ends only when allowed", () => {
    expect(isValidRange({ from: "2026-01-01", to: "2026-01-02" } as never, false)).toBe(true);
    expect(isValidRange({ from: "2026-01-02", to: "2026-01-02" } as never, false)).toBe(false);
    expect(isValidRange({ from: "2026-01-02", to: null } as never, true)).toBe(true);
    expect(isValidRange({ from: "2026-01-02", to: null } as never, false)).toBe(false);
    expect(isValidRange({ from: null, to: null }, true)).toBe(false);
  });
});

describe("ConfirmDialog", () => {
  it("requires a reason of minimum length before confirming", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    renderWithIntl(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Cancel statement"
        confirmLabel="Cancel statement"
        tone="danger"
        requireReason
        onConfirm={onConfirm}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Cancel statement" });
    const confirm = screen.getAllByRole("button", { name: "Cancel statement" }).at(-1)!;
    await userEvent.click(confirm);
    expect(await screen.findByText("Write a reason of at least 5 characters.")).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole("textbox", { name: /Reason/ }), "Wrong client");
    await userEvent.click(confirm);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("Wrong client"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(dialog).toBeTruthy();
  });

  it("asks for an optional reason and confirms without one", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderWithIntl(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Remove override"
        confirmLabel="Remove"
        askReason
        onConfirm={onConfirm}
      />,
    );
    expect(await screen.findByRole("textbox", { name: /Reason/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(undefined));
  });

  it("stays open when onConfirm rejects", async () => {
    const onOpenChange = vi.fn();
    renderWithIntl(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Approve"
        confirmLabel="Approve"
        onConfirm={() => Promise.reject(new Error("409"))}
      />,
    );
    await act(async () => {
      await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe("shouldInterceptClick", () => {
  const click = (a: HTMLAnchorElement, init: MouseEventInit = {}) => {
    document.body.appendChild(a);
    const e = new MouseEvent("click", { bubbles: true, button: 0, ...init });
    Object.defineProperty(e, "target", { value: a });
    return e;
  };
  it("intercepts same-origin navigation to another page only", () => {
    const a = document.createElement("a");
    a.href = "/ro/clients";
    expect(shouldInterceptClick(click(a), window.location.origin)).toBe(true);
    const ext = document.createElement("a");
    ext.href = "https://example.org/";
    expect(shouldInterceptClick(click(ext), window.location.origin)).toBe(false);
    const newTab = document.createElement("a");
    newTab.href = "/ro/x";
    expect(shouldInterceptClick(click(newTab, { ctrlKey: true }), window.location.origin)).toBe(
      false,
    );
    const same = document.createElement("a");
    same.href = window.location.pathname;
    expect(shouldInterceptClick(click(same), window.location.origin)).toBe(false);
  });
});

describe("FormDrawer", () => {
  it("submits the form it holds and asks before closing while dirty", async () => {
    const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    const onOpenChange = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithIntl(
      <FormDrawer
        open
        onOpenChange={onOpenChange}
        title="Add building"
        formId="b"
        submitting={false}
        dirty
      >
        <form id="b" onSubmit={onSubmit}>
          <Input aria-label="Street" />
        </form>
      </FormDrawer>,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add building" });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{Escape}");
    expect(confirm).toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(dialog).toBeTruthy();
    confirm.mockRestore();
  });
});

describe("DateInput", () => {
  it("keeps its value and offers no day after max (Max 2026-12-14)", async () => {
    renderWithIntl(
      <DateInput
        aria-label="Back on"
        value={"2026-12-14" as never}
        max={"2026-12-14" as never}
        onChange={() => {}}
      />,
    );
    const input = screen.getByRole("textbox", { name: "Back on" });
    await waitFor(() => expect(input).toHaveValue("14.12.2026"));
    const later = document.querySelector('.flatpickr-day[aria-label*="15"]');
    expect(later?.classList.contains("flatpickr-disabled")).toBe(true);
  });
});
