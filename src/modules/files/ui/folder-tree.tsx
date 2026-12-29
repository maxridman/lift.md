"use client";

import {
  ChevronDown,
  ChevronRight,
  Folder,
  Link2,
  Trash2,
  User,
  UserRound,
  Users,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Link } from "@/i18n/navigation";
import { callAction, cn, useProblem } from "@/ui";

import { type FilesTreeData, type LoadFolders, placeKey, type TreeFolder } from "./types";
import type { TreePlace, TreeView } from "./types";

const OWN: TreePlace = { space: "private", folderId: null, ownerId: null };
const SHARED: TreePlace = { space: "shared", folderId: null, ownerId: null };
/** The section of other people's My Files: it has no page of its own. */
const OWNERS_KEY = "owners";

/** The address of a place: links in the tree, the path and the list agree on it. */
export function placeHref({ space, folderId, ownerId }: TreePlace): string {
  const base = space === "private" ? "/files/my" : "/files/shared";
  if (folderId) return `${base}?folder=${folderId}`;
  return ownerId ? `${base}?owner=${ownerId}` : base;
}

/** My Links and the bin (ADR-111): one page each for both spaces. */
const LINKS_KEY = "links";
export const LINKS_HREF = "/files/links";
const BIN_KEY = "bin";
export const BIN_HREF = "/files/bin";

/** The keys from the section down to the open place, itself included. */
function openPath(view: TreeView): string[] {
  if (typeof view === "string") return [view];
  if (view.search) return [];
  const root = view.space === "shared" ? "shared" : view.owner ? `owner:${view.owner.id}` : "own";
  return [
    ...(view.owner ? [OWNERS_KEY] : []),
    root,
    ...view.path.map((p) => placeKey({ ...OWN, folderId: p.id })),
  ];
}

/**
 * The folder tree of Files, as in Windows (ADR-111): My Files, Shared Files
 * with its top folders, people's My Files for the Global Admin, My Links and the bin. The way to
 * the open folder is open and comes from the server; other folders load when
 * their arrow is pressed.
 */
export function FolderTree({
  view,
  tree,
  load,
  onNavigate,
}: {
  view: TreeView;
  tree: FilesTreeData;
  load: LoadFolders;
  /** A folder was chosen: the drawer closes. */
  onNavigate?: () => void;
}) {
  const t = useTranslations("files");
  const tn = useTranslations("nav");
  const report = useProblem();
  const [toggled, setToggled] = useState<
    Record<string, { open: boolean; place: TreePlace | null }>
  >({});
  const [fetched, setFetched] = useState<Record<string, TreeFolder[]>>({});
  const path = openPath(view);
  const current = path.at(-1);

  // Going deeper opens the way there, also through a branch closed by hand before.
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setToggled((m) =>
      Object.fromEntries(
        Object.entries(m).filter(([key, v]) => v.open || !path.slice(0, -1).includes(key)),
      ),
    );
  }

  const isOpen = (key: string) => toggled[key]?.open ?? (key === "shared" || path.includes(key));
  const childrenOf = (key: string): TreeFolder[] | undefined =>
    (key === "own" ? tree.own : key === "shared" ? tree.shared : tree.levels[key]) ?? fetched[key];
  const toggle = (key: string, place: TreePlace | null) =>
    setToggled((m) => ({ ...m, [key]: { open: !isOpen(key), place } }));

  // Branches opened by hand that the server didn't send: read when opened, and
  // again with each refresh of the page (`tree` is then a new object).
  // Read through a ref: a render of its own must not read the folders again.
  const latest = useRef({ fetched, report });
  useEffect(() => {
    latest.current = { fetched, report };
  });
  useEffect(() => {
    let stale = false;
    for (const [key, { open, place }] of Object.entries(toggled)) {
      if (!open || !place || key === "own" || key === "shared" || tree.levels[key]) continue;
      void callAction(() => load(place)).then((r) => {
        if (stale) return;
        if (r.ok) {
          setFetched((m) => ({ ...m, [key]: r.data }));
          return;
        }
        // A failed background refresh keeps what is shown, unless the folder is gone.
        const shown = latest.current.fetched[key] !== undefined;
        if (shown && r.problem.status !== 404) return;
        if (!shown) latest.current.report(r.problem);
        setToggled((m) => ({ ...m, [key]: { open: false, place } }));
        setFetched((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== key)));
      });
    }
    return () => {
      stale = true;
    };
  }, [toggled, tree, load]);

  const folders = (key: string, place: TreePlace, depth: number): ReactNode => {
    const items = childrenOf(key);
    if (!items) return <li className="px-2 py-1 text-secondary text-text-muted">{t("loading")}</li>;
    return items.map((f) => {
      const child: TreePlace = { space: place.space, folderId: f.id, ownerId: null };
      return node({
        key: placeKey(child),
        place: child,
        label: f.name,
        icon: <Folder className="size-4 shrink-0 text-primary" aria-hidden />,
        depth,
        foldable: f.hasFolders,
      });
    });
  };

  const node = (n: {
    key: string;
    place: TreePlace | null;
    label: string;
    icon: ReactNode;
    depth: number;
    foldable: boolean;
    /** The page of a node that is not a place of files. */
    href?: string;
    children?: ReactNode;
  }) => {
    const open = n.foldable && isOpen(n.key);
    const active = n.key === current;
    const name = (
      <>
        {n.icon}
        <span className="truncate">{n.label}</span>
      </>
    );
    const href = n.href ?? (n.place ? placeHref(n.place) : null);
    const row = "flex min-w-0 flex-1 items-center gap-2 py-1.5 pe-2";
    return (
      <li key={n.key}>
        <div
          className={cn(
            "flex min-h-8 items-center gap-1 rounded-md text-body text-text hover:bg-surface-hover",
            n.depth === 0 && "font-medium",
            active && "bg-primary-subtle font-medium text-primary hover:bg-primary-subtle",
          )}
        >
          {n.foldable ? (
            <button
              type="button"
              aria-expanded={open}
              aria-label={t("treeFolders", { name: n.label })}
              onClick={() => toggle(n.key, n.place)}
              className="grid size-8 shrink-0 place-items-center rounded-md text-text-muted hover:text-text"
            >
              {open ? (
                <ChevronDown className="size-4" aria-hidden />
              ) : (
                <ChevronRight className="size-4" aria-hidden />
              )}
            </button>
          ) : (
            <span className="size-8 shrink-0" />
          )}
          {href ? (
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              title={n.label}
              onClick={onNavigate}
              className={row}
            >
              {name}
            </Link>
          ) : (
            <span className={row}>{name}</span>
          )}
        </div>
        {open ? (
          <ul className="ms-4 flex flex-col">
            {n.children ?? (n.place ? folders(n.key, n.place, n.depth + 1) : null)}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <nav aria-label={t("tree")}>
      <ul className="flex flex-col gap-0.5">
        {tree.own
          ? node({
              key: "own",
              place: OWN,
              label: tn("myFiles"),
              icon: <User className="size-4 shrink-0" aria-hidden />,
              depth: 0,
              foldable: tree.own.length > 0,
            })
          : null}
        {tree.shared
          ? node({
              key: "shared",
              place: SHARED,
              label: tn("sharedFiles"),
              icon: <Users className="size-4 shrink-0" aria-hidden />,
              depth: 0,
              foldable: tree.shared.length > 0,
            })
          : null}
        {tree.owners?.length
          ? node({
              key: OWNERS_KEY,
              place: null,
              label: t("owners"),
              icon: <UserRound className="size-4 shrink-0" aria-hidden />,
              depth: 0,
              foldable: true,
              children: tree.owners.map((o) =>
                node({
                  key: `owner:${o.id}`,
                  place: { ...OWN, ownerId: o.id },
                  label: o.name ?? t("formerUser"),
                  icon: <User className="size-4 shrink-0" aria-hidden />,
                  depth: 1,
                  // Known only for the open one; elsewhere the arrow finds out.
                  foldable: childrenOf(`owner:${o.id}`)?.length !== 0,
                }),
              ),
            })
          : null}
        {tree.links
          ? node({
              key: LINKS_KEY,
              place: null,
              href: LINKS_HREF,
              label: t("links.title"),
              icon: <Link2 className="size-4 shrink-0" aria-hidden />,
              depth: 0,
              foldable: false,
            })
          : null}
        {tree.bin
          ? node({
              key: BIN_KEY,
              place: null,
              href: BIN_HREF,
              label: t("bin.title"),
              icon: <Trash2 className="size-4 shrink-0" aria-hidden />,
              depth: 0,
              foldable: false,
            })
          : null}
      </ul>
    </nav>
  );
}
