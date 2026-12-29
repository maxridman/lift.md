"use client";

import { type DragEvent, useEffect, useRef, useState } from "react";

/**
 * Files dragged in from the computer (native HTML drag and drop, no
 * library; dnd-kit moves cards inside the app and never carries files).
 * Only drags that carry files light the target up, so a card or text drag
 * does nothing. Dropped folders are counted, not read: the caller says they
 * can't be uploaded. A disabled target still swallows the drop, so the
 * browser doesn't open the file in place of the app; an enabled target
 * inside it (a folder row) wins, because it handles the event first. While
 * an enabled target is mounted, files dropped beside every target are
 * ignored too; a disabled one refuses drops on itself.
 */
export interface FileDrop {
  /** True while files are dragged over the target. */
  over: boolean;
  /** Spread onto the drop target element. */
  props: {
    onDragEnter(event: DragEvent): void;
    onDragOver(event: DragEvent): void;
    onDragLeave(event: DragEvent): void;
    onDrop(event: DragEvent): void;
  };
}

export interface DroppedFiles {
  files: File[];
  /** Folders in the drop, which are not uploaded. */
  folders: number;
}

const carriesFiles = (event: DragEvent) =>
  Array.from(event.dataTransfer?.types ?? []).includes("Files");

/**
 * React also passes on events from a portal (a drawer or menu written inside
 * the target but shown elsewhere); those are not over the target.
 */
const isInside = (event: DragEvent) =>
  event.target instanceof Node && event.currentTarget.contains(event.target);

/** Splits a drop into its files and the number of folders in it. */
function readDrop(data: DataTransfer): DroppedFiles {
  const items = Array.from(data.items ?? []).filter((item) => item.kind === "file");
  if (items.length === 0) return { files: Array.from(data.files ?? []), folders: 0 };
  const files: File[] = [];
  let folders = 0;
  for (const item of items) {
    const entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
    if (entry?.isDirectory) {
      folders += 1;
      continue;
    }
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  return { files, folders };
}

export function useFileDrop(
  onDrop: (drop: DroppedFiles) => void,
  { enabled = true }: { enabled?: boolean } = {},
): FileDrop {
  const [over, setOver] = useState(false);
  // Enter and leave fire for every child the pointer crosses; count them.
  const depth = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    // A drop anywhere ends the drag, also one an inner target took, and so
    // does leaving the window (an unmounted child never sends its leave).
    const end = () => {
      depth.current = 0;
      setOver(false);
    };
    const left = (event: globalThis.DragEvent) => {
      if (event.relatedTarget === null) end();
    };
    // A file dropped next to a target (a dialog's backdrop) is ignored, not opened by the browser.
    const ignore = (event: globalThis.DragEvent) => {
      if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
      event.preventDefault();
      if (event.type === "dragover" && event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("drop", end, true);
    window.addEventListener("dragleave", left);
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("drop", end, true);
      window.removeEventListener("dragleave", left);
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, [enabled]);

  return {
    over: enabled && over,
    props: {
      onDragEnter(event) {
        if (!enabled || !carriesFiles(event) || !isInside(event)) return;
        event.preventDefault();
        depth.current += 1;
        setOver(true);
      },
      onDragOver(event) {
        if (!carriesFiles(event) || !isInside(event)) return;
        event.preventDefault();
        if (!enabled) {
          event.dataTransfer.dropEffect = "none";
          return;
        }
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
      },
      onDragLeave(event) {
        if (!enabled || !carriesFiles(event) || !isInside(event)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      },
      onDrop(event) {
        if (!carriesFiles(event) || !isInside(event)) return;
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        if (!enabled) return;
        event.stopPropagation();
        onDrop(readDrop(event.dataTransfer));
      },
    },
  };
}
