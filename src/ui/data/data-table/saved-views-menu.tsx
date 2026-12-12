"use client";
/*
 * Saved views for a DataTable (docs/UI-COMPONENTS.md section 4.1): a named
 * search, sort and filter set plus hidden columns, stored per user and table.
 * Shown only on signed-in pages (inside PreferencesProvider).
 */
import { Bookmark, BookmarkPlus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { SavedView } from "@/platform/prefs";
import { usePreferences } from "../../layout/preferences-context";
import { Button } from "../../primitives/button";
import { Dialog } from "../../primitives/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../primitives/dropdown-menu";
import { Field } from "../../primitives/field";
import { Input } from "../../primitives/input";
import { useToast } from "../../primitives/toast";
import type { TableState } from "./state/table-state";

const MAX_NAME = 50;

function viewState(state: TableState): SavedView["state"] {
  return { q: state.q, sort: state.sort, filters: state.filters };
}

function sameView(view: SavedView, state: TableState, hidden: readonly string[]): boolean {
  const norm = (cols: readonly string[]) => [...cols].sort().join(",");
  return (
    JSON.stringify(view.state) === JSON.stringify(viewState(state)) &&
    norm(view.hiddenColumns) === norm(hidden)
  );
}

interface SavedViewsMenuProps {
  tableId: string;
  state: TableState;
  hiddenColumns: readonly string[];
  onApply: (view: SavedView) => void;
}

export function SavedViewsMenu(props: SavedViewsMenuProps) {
  const prefs = usePreferences();
  return prefs ? <Menu {...props} prefs={prefs} /> : null;
}

function Menu({
  tableId,
  state,
  hiddenColumns,
  onApply,
  prefs,
}: SavedViewsMenuProps & { prefs: NonNullable<ReturnType<typeof usePreferences>> }) {
  const t = useTranslations("ui.table.views");
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const views = prefs.views(tableId);
  const active = views.find((v) => sameView(v, state, hiddenColumns));

  const failed = (code: string) =>
    toast.add({
      tone: "danger",
      title:
        code === "too_many_views"
          ? t("tooMany")
          : code === "too_many_preferences"
            ? t("tooManyAll")
            : t("failed"),
    });

  async function onSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("nameRequired"));
      return;
    }
    setBusy(true);
    const result = await prefs.saveView(tableId, {
      v: 1,
      name: trimmed.slice(0, MAX_NAME),
      state: viewState(state),
      hiddenColumns: [...hiddenColumns],
    });
    setBusy(false);
    if (!result.ok) {
      failed(result.code);
      return;
    }
    setOpen(false);
    toast.add({ tone: "success", title: t("saved", { name: trimmed }) });
  }

  async function onDelete(view: SavedView) {
    const result = await prefs.deleteView(tableId, view.name);
    if (!result.ok && result.code !== "not_found") failed(result.code);
    else toast.add({ tone: "success", title: t("deleted", { name: view.name }) });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="secondary" size="sm" iconLeft={<Bookmark />} data-testid="saved-views">
              {active ? active.name : t("views")}
            </Button>
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("savedViews")}</DropdownMenuLabel>
            {views.length === 0 ? (
              <DropdownMenuItem disabled>{t("none")}</DropdownMenuItem>
            ) : (
              views.map((v) => (
                <DropdownMenuItem key={v.name} onClick={() => onApply(v)}>
                  <Bookmark />
                  {v.name}
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              setName(active?.name ?? "");
              setError(null);
              setOpen(true);
            }}
          >
            <BookmarkPlus />
            {t("save")}
          </DropdownMenuItem>
          {active ? (
            <DropdownMenuItem tone="danger" onClick={() => void onDelete(active)}>
              <Trash2 />
              {t("delete", { name: active.name })}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("saveTitle")}
        description={t("saveDescription")}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button onClick={() => void onSave()} loading={busy}>
              {t("saveButton")}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave();
          }}
        >
          <Field label={t("name")} error={error ?? undefined} hint={t("nameHint")} required>
            <Input
              value={name}
              maxLength={MAX_NAME}
              autoFocus
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          </Field>
        </form>
      </Dialog>
    </>
  );
}
