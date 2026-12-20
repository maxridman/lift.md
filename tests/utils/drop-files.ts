import { fireEvent } from "@testing-library/react";

/**
 * jsdom has no DataTransfer: builds one that carries files (and folders,
 * which `webkitGetAsEntry` reports as directories), as a drag from the
 * computer does.
 */
export function fileTransfer(files: File[], { folders = [] }: { folders?: string[] } = {}) {
  const items = [
    ...files.map((file) => ({
      kind: "file",
      getAsFile: () => file,
      webkitGetAsEntry: () => ({ isDirectory: false, isFile: true, name: file.name }),
    })),
    ...folders.map((name) => ({
      kind: "file",
      getAsFile: () => new File([], name),
      webkitGetAsEntry: () => ({ isDirectory: true, isFile: false, name }),
    })),
  ];
  return { types: ["Files"], files, items, dropEffect: "none" };
}

/** Drags files in from the computer and drops them on `target`. */
export function dropFiles(target: Element, files: File[], options: { folders?: string[] } = {}) {
  const dataTransfer = fileTransfer(files, options);
  fireEvent.dragEnter(target, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, { dataTransfer });
  return dataTransfer;
}
