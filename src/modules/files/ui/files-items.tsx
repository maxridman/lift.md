"use client";

import { File as FileIcon, FileImage, FileVideo, MoreVertical } from "lucide-react";
import type { ReactNode } from "react";

import {
  cn,
  DateText,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  type DroppedFiles,
  IconButton,
  useFileDrop,
} from "@/ui";

import type { FilesLayout } from "./use-files-layout";

/** A file's icon by its type; a plain one while the type isn't known. */
export function FileKindIcon({ mimeType }: { mimeType: string | null }) {
  const Icon = mimeType?.startsWith("image/")
    ? FileImage
    : mimeType?.startsWith("video/")
      ? FileVideo
      : FileIcon;
  return <Icon className="size-5 shrink-0 text-text-muted" aria-hidden />;
}

export interface FilesItemProps {
  icon: ReactNode;
  name: ReactNode;
  meta: ReactNode;
  date: string;
  menu: ReactNode;
  /** A folder that takes dropped files for itself. */
  onFiles?: (drop: DroppedFiles) => void;
  /** Said to screen readers while files are dragged over the item. */
  dropLabel?: string;
}

/** A folder or file, as a row of the list or a tile. */
export function FilesItem({
  layout,
  icon,
  name,
  meta,
  date,
  menu,
  onFiles,
  dropLabel,
}: FilesItemProps & { layout: FilesLayout }) {
  const drop = useFileDrop((d) => onFiles?.(d), { enabled: onFiles !== undefined });
  const over = drop.over && "bg-primary-subtle ring-2 ring-primary ring-inset";
  const shared = {
    "data-drop-over": drop.over || undefined,
    ...(onFiles ? drop.props : {}),
  };
  const said = drop.over && dropLabel ? <span className="sr-only">{dropLabel}</span> : null;
  if (layout === "grid") {
    return (
      <li
        className={cn(
          "flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-3 hover:bg-surface-hover",
          over,
        )}
        {...shared}
      >
        {said}
        <div className="flex h-9 items-center justify-between [&>svg]:size-8">
          {icon}
          {menu}
        </div>
        <span className="flex min-w-0 text-body font-medium text-text">{name}</span>
        <span className="flex min-w-0 justify-between gap-2 text-secondary text-text-muted">
          <span className="truncate">{meta}</span>
          <DateText value={date} format="list" className="shrink-0" />
        </span>
      </li>
    );
  }
  return (
    <li
      className={cn(
        "flex min-h-12 items-center gap-3 px-4 py-2 text-body hover:bg-surface-hover",
        over,
      )}
      {...shared}
    >
      {said}
      {icon}
      {/* On a phone the size, right or place stands under the name. */}
      <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
        <span className="flex min-w-0 font-medium text-text sm:flex-1">{name}</span>
        <span className="truncate text-secondary text-text-muted sm:w-32 sm:shrink-0 sm:text-body">
          {meta}
        </span>
      </span>
      <DateText value={date} format="list" className="shrink-0 text-end text-text-muted sm:w-24" />
      <span className="flex w-9 shrink-0 justify-end">{menu}</span>
    </li>
  );
}

export function ItemMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton label={label} variant="ghost" size="sm">
            <MoreVertical />
          </IconButton>
        }
      />
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
