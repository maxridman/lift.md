"use client";

import { Bug, ClipboardCopy, Lightbulb, ThumbsUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  FilterBar,
  inList,
  PageHeader,
  type FilterSpec,
  filterRows,
  StatusBadge,
  Tabs,
  useActionRunner,
  useTableUrlState,
  useToast,
  useStatusLabel,
} from "@/ui";

import {
  BUG_KIND,
  SUGGESTION_KINDS,
  SUGGESTION_STATUSES,
  type SuggestionKind,
  type SuggestionStatus,
  type SuggestionUrgency,
} from "../engine/suggestions";
import { SuggestionFormDrawer, type SuggestionWindow } from "./suggestion-form";

/*
 * Improvement requests (ADR-100 part C). Staff see everyone's requests and
 * their own, send new ones and support colleagues'. The Global Admin's window
 * (mode "manage") groups them by status with counts and copies the planned
 * ones as a task list for the next update.
 */

type Action<T = unknown> = (values: unknown) => Promise<ActionResult<T>>;

export interface SuggestionView {
  id: string;
  number: number;
  kind: SuggestionKind;
  title: string;
  status: SuggestionStatus;
  pageLabel: string | null;
  author: string;
  department: string;
  urgency: SuggestionUrgency;
  plannedVersion: string | null;
  votes: number;
  comments: number;
  voted: boolean;
  mine: boolean;
  createdAt: string;
}

export type StaffSide = "all" | "mine";
export type ManageSide = "new" | "review" | "planned" | "in_progress" | "closed";
export type SuggestionsSide = StaffSide | ManageSide;

const URGENCY_ORDER = { low: 0, normal: 1, high: 2 } as const;
const URGENCY_TONE = { low: "neutral", normal: "info", high: "danger" } as const;

const tableDef = defineTableState({
  defaultSort: [],
  filters: { status: "multi", kind: "multi" },
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

const spec: FilterSpec<SuggestionView> = {
  search: (s) => `#${s.number} ${s.title} ${s.pageLabel ?? ""} ${s.author}`,
  filter: {
    status: (s, v) => inList(v, s.status),
    kind: (s, v) => inList(v, s.kind),
  },
};

export function SuggestionsScreen({
  mode,
  side,
  sides,
  rows,
  counts,
  newWindow,
  taskList,
  actions,
}: {
  mode: "staff" | "manage";
  side: SuggestionsSide;
  sides: readonly SuggestionsSide[];
  rows: SuggestionView[];
  counts: Partial<Record<SuggestionsSide, number>>;
  /** Open the form at once, for this window (a link from a Help tab). */
  newWindow: SuggestionWindow | null;
  /** The planned requests as text, for the manager's "Copy as task list". */
  taskList?: string;
  actions: { submit: Action<{ id: string; number: number }>; support: Action };
}) {
  const t = useTranslations("suggestions");
  const locale = useLocale();
  const tn = useTranslations("nav");
  const ts = useTranslations("status.suggestion");
  const router = useRouter();
  const pathname = usePathname();
  const run = useActionRunner();
  const toast = useToast();
  const [state, setState] = useTableUrlState(tableDef);
  const [form, setForm] = useState<SuggestionWindow | null>(newWindow);
  const found = useMemo(() => filterRows(rows, state, spec), [rows, state]);
  const defaultSide = sides[0];

  const support = (row: SuggestionView) =>
    run(
      () => actions.support({ id: row.id, support: !row.voted }),
      row.voted ? t("unsupported") : t("supported"),
    ).catch(() => undefined);

  const copyTaskList = async () => {
    if (!taskList) return;
    try {
      await navigator.clipboard.writeText(taskList);
      toast.add({ tone: "success", title: t("copied") });
    } catch {
      toast.add({ tone: "danger", title: t("copyFailed") });
    }
  };

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<SuggestionView>[] = [
    {
      id: "title",
      header: t("title"),
      card: "title",
      sortValue: (s) => s.title,
      cell: (s) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link href={`/suggestions/${s.id}`} className="font-medium text-primary hover:underline">
            <span className="text-text-muted numeric">#{s.number}</span> {s.title}
          </Link>
          {s.pageLabel ? (
            <span className="text-secondary text-text-muted">{s.pageLabel}</span>
          ) : null}
        </div>
      ),
    },
    {
      id: "kind",
      header: t("kind"),
      sortValue: (s) => t(`kinds.${s.kind}`),
      cell: (s) => <Badge tone="neutral">{t(`kinds.${s.kind}`)}</Badge>,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (s) => statusLabel("suggestion", s.status),
      cell: (s) => (
        <span className="flex flex-col items-start gap-0.5">
          <StatusBadge domain="suggestion" status={s.status} />
          {s.plannedVersion &&
          (s.status === "planned" || s.status === "in_progress" || s.status === "done") ? (
            <span className="text-secondary text-text-muted">{s.plannedVersion}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "author",
      header: t("author"),
      card: "subtitle",
      sortValue: (s) => s.author,
      cell: (s) => (
        <span className="flex flex-col">
          <span>{s.author}</span>
          <span className="text-secondary text-text-muted">{s.department}</span>
        </span>
      ),
    },
    {
      id: "urgency",
      header: t("urgency"),
      sortValue: (s) => URGENCY_ORDER[s.urgency],
      cell: (s) => <Badge tone={URGENCY_TONE[s.urgency]}>{t(`urgencies.${s.urgency}`)}</Badge>,
    },
    {
      id: "votes",
      header: t("support"),
      nowrap: true,
      sortValue: (s) => s.votes,
      cell: (s) =>
        s.mine ? (
          <span className="text-text-muted numeric">{t("votes", { n: s.votes })}</span>
        ) : (
          <Button
            size="sm"
            variant={s.voted ? "primary" : "secondary"}
            iconLeft={<ThumbsUp />}
            aria-pressed={s.voted}
            onClick={() => void support(s)}
          >
            {t("supportButton", { n: s.votes })}
          </Button>
        ),
    },
    {
      id: "createdAt",
      header: t("createdAt"),
      nowrap: true,
      sortValue: (s) => s.createdAt,
      cell: (s) => <DateText value={s.createdAt} format="relative" />,
    },
  ];

  const table = (
    <DataTable
      tableId={`suggestions-${mode}`}
      label={t(mode === "manage" ? "manageTitle" : "pageTitle")}
      columns={columns}
      rows={found}
      getRowId={(s) => s.id}
      state={state}
      onStateChange={setState}
      status="ready"
      empty={{ title: t(`none.${side}`), description: t("noneHint") }}
      toolbar={
        <FilterBar
          state={state}
          onStateChange={setState}
          searchPlaceholder={t("search")}
          filters={[
            ...(mode === "staff" || side === "closed"
              ? [
                  {
                    id: "status",
                    label: t("status"),
                    kind: "multi" as const,
                    options: SUGGESTION_STATUSES.map((s) => ({ value: s, label: ts(s) })),
                  },
                ]
              : []),
            {
              id: "kind",
              label: t("kind"),
              kind: "multi",
              options: SUGGESTION_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })).sort(
                (a, b) => a.label.localeCompare(b.label, locale),
              ),
            },
          ]}
        />
      }
    />
  );

  return (
    <>
      <PageHeader
        title={t(mode === "manage" ? "manageTitle" : "pageTitle")}
        description={t(mode === "manage" ? "manageDescription" : "description")}
        breadcrumbs={[
          { label: tn(mode === "manage" ? "groupAdmin" : "groupOverview") },
          { label: t(mode === "manage" ? "manageTitle" : "pageTitle") },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            {mode === "manage" && side === "planned" && taskList ? (
              <Button
                variant="secondary"
                iconLeft={<ClipboardCopy />}
                onClick={() => void copyTaskList()}
              >
                {t("copyTaskList")}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              iconLeft={<Bug />}
              onClick={() => setForm({ pagePath: null, pageLabel: null, kind: BUG_KIND })}
            >
              {t("newBug")}
            </Button>
            <Button
              iconLeft={<Lightbulb />}
              onClick={() => setForm({ pagePath: null, pageLabel: null })}
            >
              {t("new")}
            </Button>
          </div>
        }
      />
      <Tabs<SuggestionsSide>
        guideId="suggestions.tab"
        value={side}
        onValueChange={(v) =>
          router.replace(v === defaultSide ? pathname : `${pathname}?side=${v}`)
        }
        items={sides.map((s) => ({
          value: s,
          label: t(`sides.${s}`),
          ...(counts[s] !== undefined ? { count: counts[s] } : {}),
          content: s === side ? table : null,
        }))}
      />
      {form ? (
        <SuggestionFormDrawer
          open
          onOpenChange={(o) => {
            if (o) return;
            setForm(null);
            // A Help tab link (?new=1) is spent once the form closes.
            if (newWindow) router.replace(pathname);
          }}
          window={form}
          action={actions.submit}
          onDone={(sent) => router.push(`/suggestions/${sent.id}`)}
        />
      ) : null}
    </>
  );
}
