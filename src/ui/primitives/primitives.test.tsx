import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Plus } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../tests/utils/render";
import { Alert } from "./alert";
import { Avatar, initials } from "./avatar";
import { Badge } from "./badge";
import { Button, IconButton, buttonVariants } from "./button";
import { Checkbox, Switch } from "./checkbox";
import { Dialog, Drawer } from "./dialog";
import { Field } from "./field";
import { FoldCard } from "./fold-card";
import { Input, Textarea } from "./input";
import { ProgressBar } from "./progress-bar";
import { RadioGroup } from "./radio-group";
import { Skeleton } from "./skeleton";
import { Tabs } from "./tabs";

describe("Button", () => {
  it("gives link-style secondary buttons the same outline as <Button>", () => {
    const classes = buttonVariants({ variant: "secondary", size: "sm" }).split(" ");
    expect(classes).toContain("border-border-strong");
    expect(classes).not.toContain("border-transparent");
  });

  it("defaults to type=button and fires onClick", async () => {
    const onClick = vi.fn();
    renderWithIntl(<Button onClick={onClick}>Save</Button>);
    const btn = screen.getByRole("button", { name: "Save" });
    expect(btn).toHaveAttribute("type", "button");
    await userEvent.click(btn);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("is disabled and busy while loading", async () => {
    const onClick = vi.fn();
    renderWithIntl(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const btn = screen.getByRole("button", { name: "Save" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("IconButton gets its accessible name from label", () => {
    renderWithIntl(
      <IconButton label="Add elevator">
        <Plus />
      </IconButton>,
    );
    expect(screen.getByRole("button", { name: "Add elevator" })).toBeInTheDocument();
  });
});

describe("Field", () => {
  it("wires label, hint, error and aria attributes to the control", () => {
    renderWithIntl(
      <Field label="IDNO" hint="13 digits" error="Invalid IDNO" required>
        <Input />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: /IDNO/ });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).toHaveAccessibleDescription("Invalid IDNO 13 digits");
  });

  it("supports a render function for custom controls", () => {
    renderWithIntl(<Field label="Notes">{(p) => <Textarea {...p} />}</Field>);
    expect(screen.getByRole("textbox", { name: "Notes" })).toBeInTheDocument();
  });
});

describe("Input", () => {
  it("marks invalid inputs and renders prefix and suffix", () => {
    renderWithIntl(<Input aria-label="Amount" invalid suffix="lei" />);
    expect(screen.getByRole("textbox", { name: "Amount" })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("lei")).toBeInTheDocument();
  });
});

describe("Checkbox, Switch and RadioGroup", () => {
  it("toggles a labelled checkbox", async () => {
    const onChange = vi.fn();
    renderWithIntl(<Checkbox label="VAT exempt" onCheckedChange={onChange} />);
    await userEvent.click(screen.getByText("VAT exempt"));
    expect(onChange).toHaveBeenCalledWith(true, expect.anything());
  });

  it("toggles a switch", async () => {
    const onChange = vi.fn();
    renderWithIntl(<Switch label="Compact rows" onCheckedChange={onChange} />);
    await userEvent.click(screen.getByRole("switch", { name: "Compact rows" }));
    expect(onChange).toHaveBeenCalledWith(true, expect.anything());
  });

  it("selects a radio option", async () => {
    const onChange = vi.fn();
    renderWithIntl(
      <RadioGroup
        aria-label="Billing"
        options={[
          { value: "monthly", label: "Monthly" },
          { value: "quarterly", label: "Quarterly" },
        ]}
        defaultValue="monthly"
        onValueChange={onChange}
      />,
    );
    await userEvent.click(screen.getByRole("radio", { name: "Quarterly" }));
    expect(onChange).toHaveBeenCalledWith("quarterly");
  });
});

describe("Dialog and Drawer", () => {
  it("opens from a trigger and closes with the close button", async () => {
    renderWithIntl(
      <Dialog title="Delete client" trigger={<Button>Open</Button>} footer={<Button>OK</Button>} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete client" });
    expect(dialog).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps a drawer open when onBeforeClose returns false", async () => {
    const onOpenChange = vi.fn();
    renderWithIntl(
      <Drawer open title="Edit elevator" onOpenChange={onOpenChange} onBeforeClose={() => false}>
        body
      </Drawer>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Edit elevator" })).toBeInTheDocument();
  });

  it("slides a navigation panel in from the left", async () => {
    renderWithIntl(
      <Drawer open side="left" title="Folders" onOpenChange={() => {}}>
        body
      </Drawer>,
    );
    const panel = await screen.findByRole("dialog", { name: "Folders" });
    expect(panel.getAttribute("data-side")).toBe("left");
    expect(panel.className).toContain("start-0");
  });
});

describe("display primitives", () => {
  it("Badge, Alert, Skeleton, Avatar render accessibly", () => {
    renderWithIntl(
      <>
        <Badge tone="success">Paid</Badge>
        <Alert tone="danger" title="Upload failed" />
        <Skeleton rows={3} />
        <Avatar name="Ion Popescu" />
      </>,
    );
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Upload failed");
    expect(screen.getByLabelText("Ion Popescu")).toHaveTextContent("IP");
  });

  it("ProgressBar reports a clamped percentage", () => {
    renderWithIntl(
      <>
        <ProgressBar value={0.42} label="Saving companies" />
        <ProgressBar value={3} label="Over" />
        <ProgressBar value={Number.NaN} label="Unknown" />
      </>,
    );
    expect(screen.getByRole("progressbar", { name: "Saving companies" })).toHaveAttribute(
      "aria-valuenow",
      "42",
    );
    expect(screen.getByRole("progressbar", { name: "Over" })).toHaveAttribute(
      "aria-valuenow",
      "100",
    );
    expect(screen.getByRole("progressbar", { name: "Unknown" })).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
  });

  it("initials handles single and multi-part names", () => {
    expect(initials("ana")).toBe("A");
    expect(initials("  Vasile  Ion Rusu ")).toBe("VR");
    expect(initials("")).toBe("");
  });

  it("Tabs switch panels with the keyboard", async () => {
    renderWithIntl(
      <Tabs
        items={[
          { value: "a", label: "Details", content: "Details panel" },
          { value: "b", label: "History", content: "History panel", count: 4 },
        ]}
      />,
    );
    expect(screen.getByText("Details panel")).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: /History/ }));
    expect(screen.getByText("History panel")).toBeVisible();
  });
});

describe("FoldCard", () => {
  it("starts folded, mounts its content only when opened", async () => {
    renderWithIntl(
      <FoldCard title="Equipment">
        <p>Kleemann</p>
      </FoldCard>,
    );
    expect(screen.queryByText("Kleemann")).toBeNull();
    await userEvent.click(screen.getByText("Equipment"));
    expect(await screen.findByText("Kleemann")).toBeInTheDocument();
  });

  it("can start open", () => {
    renderWithIntl(
      <FoldCard title="Location" defaultOpen>
        <p>Map</p>
      </FoldCard>,
    );
    expect(screen.getByText("Map")).toBeInTheDocument();
  });
});
