"use client";

import { Folder, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useRef, useState } from "react";

import { Button, Card, DateText, Dialog, EmptyState, Select, useLiveRefresh, useToast } from "@/ui";

import { FilesHeader } from "./files-header";
import { FileKindIcon } from "./files-items";
import { FILES_REFRESH_MS } from "./files-screen";
import { TreeButton, TreePane } from "./tree-pane";
import type { BinScreenView, FilesAction, FilesTreeData, LoadFolders } from "./types";
import { useFilesAction } from "./use-files-action";

export interface BinActions {
  restoreFolder: FilesAction<{ name: string }>;
  restoreEntry: FilesAction;
}

type Item = BinScreenView["items"][number];

/**
 * The bin of Files (ADR-111): what the person may bring back, newest first,
 * for 30 days. An item whose shared folder is gone asks where to put it.
 */
export function BinScreen({
  view,
  tree,
  loadFolders,
  actions,
  help,
}: {
  view: BinScreenView;
  tree: FilesTreeData;
  loadFolders: LoadFolders;
  actions: BinActions;
  help?: ReactNode;
}) {
  const t = useTranslations("files");
  const tn = useTranslations("nav");
  const toast = useToast();
  const { busy, run } = useFilesAction();
  const [treeOpen, setTreeOpen] = useState(false);
  /** The item a folder is being chosen for; kept while the dialog closes. */
  const [placing, setPlacing] = useState<Item | null>(null);
  const [asking, setAsking] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useLiveRefresh(FILES_REFRESH_MS);

  const nameOf = (item: Item) => item.name ?? t("bin.unnamed");
  const restored = (name: string) => {
    toast.add({ tone: "success", title: t("bin.restored", { name }) });
    // The pressed button goes with its row.
    listRef.current?.focus();
  };
  const restore = (item: Item, toFolderId: string | null) =>
    item.kind === "folder"
      ? run(actions.restoreFolder, { folderId: item.id, toFolderId }, (r) =>
          // Its name may have got a number.
          restored(r.name),
        )
      : run(actions.restoreEntry, { entryId: item.id, toFolderId }, () => restored(nameOf(item)));
  const press = (item: Item) => {
    if (!item.needsFolder) return void restore(item, null);
    setPlacing(item);
    setTarget(null);
    setAsking(true);
  };

  return (
    <div className="flex items-start gap-6">
      <TreePane
        view={null}
        tree={tree}
        load={loadFolders}
        open={treeOpen}
        onOpenChange={setTreeOpen}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <FilesHeader
          parents={[]}
          title={t("bin.title")}
          description={t("bin.description")}
          actions={help}
        />
        <div className="lg:hidden">
          <TreeButton onClick={() => setTreeOpen(true)} />
        </div>
        <div
          ref={listRef}
          tabIndex={-1}
          role="group"
          aria-label={t("bin.title")}
          className="outline-none"
        >
          <Card padding="none" className="overflow-hidden">
            {view.items.length === 0 ? (
              <EmptyState title={t("bin.empty")} description={t("bin.emptyHint")} />
            ) : (
              <ul
                data-guide="files.bin"
                aria-label={t("bin.items")}
                className="divide-y divide-border"
              >
                {view.items.map((item) => {
                  const section = tn(item.space === "private" ? "myFiles" : "sharedFiles");
                  const place = item.from ? `${section} / ${item.from}` : section;
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-body hover:bg-surface-hover sm:flex-nowrap"
                    >
                      {item.kind === "folder" ? (
                        <Folder className="size-5 shrink-0 text-primary" aria-hidden />
                      ) : (
                        <FileKindIcon mimeType={item.mimeType} />
                      )}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-text">{nameOf(item)}</span>
                        <span className="truncate text-secondary text-text-muted">
                          {t("bin.from", { place })}
                        </span>
                      </span>
                      <span className="flex w-full shrink-0 flex-col text-secondary text-text-muted sm:w-48">
                        <span className="flex gap-2">
                          <DateText value={item.deletedAt} format="list" />
                          {t("bin.daysLeft", { count: item.daysLeft })}
                        </span>
                        {item.deletedBy ? (
                          <span className="truncate">
                            {t("bin.deletedBy", { name: item.deletedBy })}
                          </span>
                        ) : null}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<RotateCcw />}
                        disabled={busy}
                        aria-label={t("bin.restoreItem", { name: nameOf(item) })}
                        onClick={() => press(item)}
                      >
                        {t("bin.restore")}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
        {view.more ? <p className="text-secondary text-text-muted">{t("bin.more")}</p> : null}
      </div>

      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title={placing ? t("bin.where", { name: nameOf(placing) }) : ""}
        description={view.folders.length > 0 ? t("bin.whereHint") : t("bin.noFolders")}
        footer={
          <Button
            disabled={busy || !target}
            onClick={async () => {
              if (placing && target && (await restore(placing, target))) setAsking(false);
            }}
          >
            {t("bin.restore")}
          </Button>
        }
      >
        {view.folders.length > 0 ? (
          <Select
            aria-label={t("bin.whereFolder")}
            placeholder={t("bin.whereFolder")}
            options={view.folders.map((f) => ({ value: f.id, label: f.name }))}
            value={target}
            onChange={setTarget}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
