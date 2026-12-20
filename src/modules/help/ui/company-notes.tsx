"use client";

import { Archive, Pencil, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  callAction,
  Card,
  ConfirmDialog,
  ErrorState,
  MediaGallery,
  SchemaFormDrawer,
  Skeleton,
  useActionRunner,
} from "@/ui";

import { HELP_LOCALES, type HelpLocale } from "../engine/article";
import { linkParts, type NoteText } from "../engine/notes";
import { saveNoteSchema } from "../schemas";

export interface CompanyNoteItem {
  id: string;
  version: number;
  text: string;
  body: NoteText | null;
  image: { id: string; name: string; mimeType: string; sizeBytes?: number } | null;
}

export interface CompanyNotesData {
  notes: CompanyNoteItem[];
  canManage: boolean;
}

export interface CompanyNotesActions {
  load: (input: { articleId: string }) => Promise<ActionResult<CompanyNotesData>>;
  create: (values: unknown) => Promise<ActionResult<{ id: string }>>;
  save: (values: unknown) => Promise<ActionResult<{ id: string }>>;
  archive: (values: unknown) => Promise<ActionResult<null>>;
}

type State =
  | { state: "loading" }
  | { state: "error"; requestId: string }
  | { state: "ready"; data: CompanyNotesData };

const FIELD: Record<HelpLocale, string> = { ro: "bodyRo", ru: "bodyRu", en: "bodyEn" };
const asLocale = (raw: string): HelpLocale =>
  (HELP_LOCALES as readonly string[]).includes(raw) ? (raw as HelpLocale) : "ro";

/** Plain text with paragraphs; web addresses become links (no HTML is ever rendered). */
function NoteBody({ text }: { text: string }) {
  return (
    <p className="text-body whitespace-pre-line text-text" data-testid="help-note-text">
      {linkParts(text).map((part, i) =>
        part.kind === "link" ? (
          <a
            key={i}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-primary underline underline-offset-2"
          >
            {part.text}
          </a>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  );
}

/**
 * The company's own rules under a help article (ADR-100 step 6). Everyone who
 * sees the article sees its notes; Global Admin and Admin (help.notes.manage)
 * add, change and archive them. Hidden for readers when there are none.
 */
export function CompanyNotes({
  articleId,
  actions,
}: {
  articleId: string;
  actions: CompanyNotesActions;
}) {
  const t = useTranslations("help.notes");
  const locale = asLocale(useLocale());
  const run = useActionRunner();
  const [state, setState] = useState<State>({ state: "loading" });
  const [editing, setEditing] = useState<CompanyNoteItem | "new" | null>(null);
  const [archiving, setArchiving] = useState<CompanyNoteItem | null>(null);

  const { load } = actions;
  const reload = useCallback(() => {
    void callAction(() => load({ articleId })).then((result) =>
      setState(
        result.ok
          ? { state: "ready", data: result.data }
          : { state: "error", requestId: result.problem.requestId },
      ),
    );
  }, [articleId, load]);
  useEffect(reload, [reload]);

  if (state.state === "loading") {
    return (
      <div aria-busy="true" aria-label={t("loading")} className="max-w-4xl">
        <Skeleton rows={2} />
      </div>
    );
  }
  if (state.state === "error") {
    return (
      <div className="max-w-4xl">
        <ErrorState title={t("error")} requestId={state.requestId} onRetry={reload} />
      </div>
    );
  }
  const { notes, canManage } = state.data;
  if (!notes.length && !canManage) return null;

  const order = [locale, ...HELP_LOCALES.filter((l) => l !== locale)];
  const current = editing === "new" ? null : editing;

  return (
    <>
      <Card
        className="max-w-4xl"
        title={t("title")}
        description={canManage ? t("manageHint") : undefined}
        data-testid="help-notes"
        actions={
          canManage ? (
            <Button variant="secondary" iconLeft={<Plus />} onClick={() => setEditing("new")}>
              {t("add")}
            </Button>
          ) : undefined
        }
      >
        {notes.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {notes.map((note) => (
              <li
                key={note.id}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0"
                data-testid="help-note"
              >
                <NoteBody text={note.text} />
                {note.image ? <MediaGallery files={[note.image]} /> : null}
                {canManage ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      iconLeft={<Pencil />}
                      onClick={() => setEditing(note)}
                    >
                      {t("edit")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconLeft={<Archive />}
                      onClick={() => setArchiving(note)}
                    >
                      {t("archive")}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body text-text-muted">{t("empty")}</p>
        )}
      </Card>
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={(open) => !open && setEditing(null)}
          formId="help-note"
          title={current ? t("edit") : t("add")}
          intro={t("formIntro")}
          submitLabel={t("save")}
          schema={saveNoteSchema}
          defaults={{
            id: current?.id ?? null,
            version: current?.version ?? null,
            articleId,
            ...Object.fromEntries(HELP_LOCALES.map((l) => [FIELD[l], current?.body?.[l] ?? ""])),
            imageFileIds: current?.image ? [current.image.id] : [],
          }}
          fields={[
            ...order.map((l, i) => ({
              name: FIELD[l],
              label: t("bodyIn", { language: t(`languages.${l}`) }),
              kind: "textarea" as const,
              required: i === 0,
              hint: i === 0 ? t("bodyHint") : undefined,
            })),
            {
              name: "imageFileIds",
              label: t("image"),
              kind: "files",
              upload: { purpose: "help.notes", accept: "image/*", camera: true, maxFiles: 1 },
            },
          ]}
          action={current ? actions.save : actions.create}
          success={t("saved")}
          idempotent={!current}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && setArchiving(null)}
        title={t("archiveTitle")}
        description={t("archiveHint")}
        confirmLabel={t("archive")}
        tone="danger"
        onConfirm={async () => {
          if (!archiving) return;
          await run(
            () => actions.archive({ id: archiving.id, version: archiving.version }),
            t("archived"),
          );
          setArchiving(null);
          reload();
        }}
      />
    </>
  );
}
