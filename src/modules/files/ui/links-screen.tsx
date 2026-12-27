"use client";

import { Folder } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useRef, useState } from "react";

import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  EmptyState,
  useLiveRefresh,
} from "@/ui";

import { FilesHeader } from "./files-header";
import { FileKindIcon } from "./files-items";
import { TreeButton, TreePane } from "./tree-pane";
import type { FilesAction, FilesTreeData, LinksScreenView, LoadFolders } from "./types";
import { useFilesAction } from "./use-files-action";

type Item = LinksScreenView["items"][number];

const TONE: Record<Item["state"], BadgeTone> = {
  active: "success",
  expired: "neutral",
  closed: "neutral",
  stopped: "warning",
  locked: "danger",
};

/** Downloads and closed links aren't urgent, and the list asks much of the database. */
const LINKS_REFRESH_MS = 60_000;

/**
 * My Links (ADR-111): the links the person made for people outside the
 * company, whether they still open and how often they were used. A manager of
 * all shared folders also sees colleagues' links to shared files.
 */
export function LinksScreen({
  view,
  tree,
  loadFolders,
  close,
  help,
}: {
  view: LinksScreenView;
  tree: FilesTreeData;
  loadFolders: LoadFolders;
  close: FilesAction;
  help?: ReactNode;
}) {
  const t = useTranslations("files.links");
  const { run } = useFilesAction();
  const [treeOpen, setTreeOpen] = useState(false);
  /** The link asked about; kept while the dialog closes. */
  const [closing, setClosing] = useState<Item | null>(null);
  const [asking, setAsking] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  useLiveRefresh(LINKS_REFRESH_MS);
  const nameOf = (item: Item) => item.name ?? t(item.kind === "folder" ? "noFolder" : "noFile");

  return (
    <div className="flex items-start gap-6">
      <TreePane
        view="links"
        tree={tree}
        load={loadFolders}
        open={treeOpen}
        onOpenChange={setTreeOpen}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <FilesHeader
          parents={[]}
          title={t("title")}
          description={t("description")}
          actions={help}
        />
        <div className="lg:hidden">
          <TreeButton onClick={() => setTreeOpen(true)} />
        </div>
        <div
          ref={listRef}
          data-guide="files.links"
          tabIndex={-1}
          role="group"
          aria-label={t("title")}
          className="outline-none"
        >
          <Card padding="none" className="overflow-hidden">
            {view.items.length === 0 ? (
              <EmptyState title={t("empty")} description={t("emptyHint")} />
            ) : (
              <ul aria-label={t("items")} className="divide-y divide-border">
                {view.items.map((item) => (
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
                        {t("for", { recipient: item.recipient })}
                        {item.author ? ` · ${t("by", { name: item.author })}` : null}
                      </span>
                    </span>
                    <span className="flex w-full shrink-0 flex-col gap-1 text-secondary text-text-muted sm:w-56">
                      <span className="flex items-center gap-2">
                        <Badge tone={TONE[item.state]}>{t(`state.${item.state}`)}</Badge>
                        {item.state === "active" ? (
                          <span>
                            {t("untilShort")} <DateText value={item.expiresAt} format="list" />
                          </span>
                        ) : null}
                      </span>
                      <span>
                        {t("downloads", { count: item.downloads })}
                        {item.lastDownload ? (
                          <>
                            , {t("last")} <DateText value={item.lastDownload} format="list" />
                          </>
                        ) : null}
                      </span>
                    </span>
                    <span className="flex w-24 shrink-0 justify-end">
                      {item.state === "active" || item.state === "stopped" ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={t("closeItem", { name: nameOf(item) })}
                          onClick={() => {
                            setClosing(item);
                            setAsking(true);
                          }}
                        >
                          {t("close")}
                        </Button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        {view.more ? <p className="text-secondary text-text-muted">{t("more")}</p> : null}
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title={closing ? t("closeTitle", { name: nameOf(closing) }) : ""}
        description={t("closeHint")}
        confirmLabel={t("closeConfirm")}
        onConfirm={async () => {
          if (closing && (await run(close, { linkId: closing.id }))) {
            setAsking(false);
            // The pressed button goes with the link's state.
            listRef.current?.focus();
          }
        }}
      />
    </div>
  );
}
