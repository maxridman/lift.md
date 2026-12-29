import { fireEvent, render, screen } from "@testing-library/react";
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vitest";

import { dropFiles, fileTransfer } from "../../../tests/utils/drop-files";
import { type DroppedFiles, useFileDrop } from "./use-file-drop";

function Zone({ onDrop, enabled }: { onDrop(d: DroppedFiles): void; enabled?: boolean }) {
  const drop = useFileDrop(onDrop, { enabled });
  return (
    <div data-testid="zone" data-over={drop.over} {...drop.props}>
      <span>inside</span>
    </div>
  );
}

const pdf = (name = "act.pdf") => new File(["x"], name, { type: "application/pdf" });

describe("useFileDrop", () => {
  it("lights up while files are dragged over, also across its children", () => {
    render(<Zone onDrop={vi.fn()} />);
    const zone = screen.getByTestId("zone");
    const dataTransfer = fileTransfer([pdf()]);
    fireEvent.dragEnter(zone, { dataTransfer });
    fireEvent.dragEnter(screen.getByText("inside"), { dataTransfer });
    fireEvent.dragLeave(zone, { dataTransfer });
    expect(zone.dataset.over).toBe("true");
    fireEvent.dragLeave(screen.getByText("inside"), { dataTransfer });
    expect(zone.dataset.over).toBe("false");
  });

  it("hands over the dropped files and counts the folders", () => {
    const onDrop = vi.fn();
    render(<Zone onDrop={onDrop} />);
    const file = pdf();
    dropFiles(screen.getByTestId("zone"), [file], { folders: ["Acte"] });
    expect(onDrop).toHaveBeenCalledWith({ files: [file], folders: 1 });
    expect(screen.getByTestId("zone").dataset.over).toBe("false");
  });

  it("ignores drags that carry no files, such as a card or text", () => {
    const onDrop = vi.fn();
    render(<Zone onDrop={onDrop} />);
    const zone = screen.getByTestId("zone");
    const dataTransfer = { types: ["text/plain"], files: [], items: [] };
    fireEvent.dragEnter(zone, { dataTransfer });
    fireEvent.drop(zone, { dataTransfer });
    expect(zone.dataset.over).toBe("false");
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("refuses the drop when disabled, without the browser opening the file", () => {
    const onDrop = vi.fn();
    render(<Zone onDrop={onDrop} enabled={false} />);
    const zone = screen.getByTestId("zone");
    const dataTransfer = fileTransfer([pdf()]);
    fireEvent.dragEnter(zone, { dataTransfer });
    expect(fireEvent.dragOver(zone, { dataTransfer })).toBe(false); // default prevented
    expect(dataTransfer.dropEffect).toBe("none");
    expect(fireEvent.drop(zone, { dataTransfer })).toBe(false);
    expect(zone.dataset.over).toBe("false");
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("lets an inner target take the drop before the outer one", () => {
    const outer = vi.fn();
    const inner = vi.fn();
    function Nested() {
      const o = useFileDrop(outer);
      const i = useFileDrop(inner);
      return (
        <div data-testid="outer" data-over={o.over} {...o.props}>
          <div data-testid="inner" {...i.props} />
        </div>
      );
    }
    render(<Nested />);
    dropFiles(screen.getByTestId("inner"), [pdf()]);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    // The outer zone stops lighting up although it never saw the drop.
    expect(screen.getByTestId("outer").dataset.over).toBe("false");
  });

  it("ignores a drag over a portal written inside the target", () => {
    const onDrop = vi.fn();
    function WithPortal() {
      const drop = useFileDrop(onDrop);
      return (
        <div data-testid="zone" data-over={drop.over} {...drop.props}>
          {createPortal(<div data-testid="drawer" />, document.body)}
        </div>
      );
    }
    render(<WithPortal />);
    const drawer = screen.getByTestId("drawer");
    const dataTransfer = fileTransfer([pdf()]);
    fireEvent.dragEnter(drawer, { dataTransfer });
    expect(screen.getByTestId("zone").dataset.over).toBe("false");
    fireEvent.dragOver(drawer, { dataTransfer });
    expect(dataTransfer.dropEffect).toBe("none");
    expect(fireEvent.drop(drawer, { dataTransfer })).toBe(false); // the browser never opens the file
    expect(onDrop).not.toHaveBeenCalled();
  });
});
