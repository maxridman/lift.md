"use client";

import { FolderTree as TreeIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button, Drawer } from "@/ui";

import { FolderTree } from "./folder-tree";
import type { FilesScreenView, FilesTreeData, LoadFolders } from "./types";

/** The folder tree beside a page of Files: a column on a computer, a drawer on a phone. */
export function TreePane({
  view,
  tree,
  load,
  open,
  onOpenChange,
}: {
  /** The open place; null on the bin. */
  view: FilesScreenView | null;
  tree: FilesTreeData;
  load: LoadFolders;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("files");
  const nav = (
    <FolderTree view={view} tree={tree} load={load} onNavigate={() => onOpenChange(false)} />
  );
  return (
    <>
      <aside className="sticky top-20 hidden max-h-media w-64 shrink-0 overflow-y-auto border-e border-border pe-4 lg:block">
        {nav}
      </aside>
      <Drawer open={open} onOpenChange={onOpenChange} title={t("tree")} side="left">
        {nav}
      </Drawer>
    </>
  );
}

/** Opens the tree on a phone. */
export function TreeButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations("files");
  return (
    <Button className="lg:hidden" variant="secondary" iconLeft={<TreeIcon />} onClick={onClick}>
      {t("tree")}
    </Button>
  );
}
