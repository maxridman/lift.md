"use client";
/*
 * KanbanBoard (M4 phase 3, ADR-032): columns of cards that move by drag and
 * drop (mouse, touch and keyboard through @dnd-kit) or through each card's
 * "Move" menu. A move shows at once and is rolled back if `onMove` rejects.
 */
import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  type UniqueIdentifier,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowRight, ArrowUp, EllipsisVertical, GripVertical } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";

import { cn } from "../lib/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../primitives/dropdown-menu";

export interface KanbanColumn {
  id: string;
  title: string;
  /** Cards can't be moved here by hand: the menu leaves it out and a drop is cancelled. */
  locked?: boolean;
}

export interface KanbanMove {
  id: string;
  columnId: string;
  /** Place in the target column, counted from 0, after the card left its old place. */
  index: number;
}

export interface KanbanBoardProps<T> {
  columns: readonly KanbanColumn[];
  /** Cards in display order; each column shows its cards in this order. */
  items: readonly T[];
  /** Keep the accessors stable (module-level or memoized): a new one rebuilds the board. */
  getId: (item: T) => string;
  getColumn: (item: T) => string;
  /** Short name of a card, for screen readers and the menu. */
  getLabel: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  /** Cards the reader may not move show no handle and no menu. */
  canMove?: (item: T) => boolean;
  /**
   * Saves a move; a rejection rolls the board back. Show the reason yourself (a toast).
   * Resolve to `false` to put the card back without a failure message (a step that asks first).
   */
  onMove: (move: KanbanMove) => Promise<unknown>;
  "aria-label": string;
  className?: string;
}

type Layout = Record<string, string[]>;

/** Droppable ids of columns carry a prefix, so a column and a card never share an id. */
const COLUMN = "column:";

function layoutOf<T>(
  columns: readonly KanbanColumn[],
  items: readonly T[],
  getId: (item: T) => string,
  getColumn: (item: T) => string,
): Layout {
  const layout: Layout = Object.fromEntries(columns.map((c) => [c.id, [] as string[]]));
  for (const item of items) layout[getColumn(item)]?.push(getId(item));
  return layout;
}

function columnOf(layout: Layout, id: UniqueIdentifier): string | undefined {
  const key = String(id);
  if (key.startsWith(COLUMN)) {
    const columnId = key.slice(COLUMN.length);
    return Object.hasOwn(layout, columnId) ? columnId : undefined;
  }
  return Object.keys(layout).find((c) => layout[c]!.includes(key));
}

/** The layout with one card moved to `columnId` at `index`. */
export function moveInLayout(layout: Layout, id: string, columnId: string, index: number): Layout {
  const next: Layout = Object.fromEntries(
    Object.entries(layout).map(([c, ids]) => [c, ids.filter((x) => x !== id)]),
  );
  const target = next[columnId] ?? [];
  const at = Math.max(0, Math.min(index, target.length));
  next[columnId] = [...target.slice(0, at), id, ...target.slice(at)];
  return next;
}

/** Where a card dragged over `overId` lands: a card's place, or the end of a column. */
function dropOn(
  layout: Layout,
  activeId: string,
  overId: UniqueIdentifier,
): { columnId: string; index: number; layout: Layout } | undefined {
  const from = columnOf(layout, activeId);
  const to = columnOf(layout, overId);
  if (!from || !to) return undefined;
  const ids = layout[to]!;
  const overIndex = ids.indexOf(String(overId));
  if (from === to) {
    const fromIndex = ids.indexOf(activeId);
    const next = overIndex >= 0 ? arrayMove(ids, fromIndex, overIndex) : ids;
    return { columnId: to, index: next.indexOf(activeId), layout: { ...layout, [to]: next } };
  }
  const index = overIndex >= 0 ? overIndex : ids.length;
  return { columnId: to, index, layout: moveInLayout(layout, activeId, to, index) };
}

const iconButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover max-md:size-11";

export function KanbanBoard<T>({
  columns,
  items,
  getId,
  getColumn,
  getLabel,
  renderCard,
  canMove,
  onMove,
  "aria-label": ariaLabel,
  className,
}: KanbanBoardProps<T>) {
  const t = useTranslations("ui.kanban");
  const contextId = useId();
  const fromProps = useMemo(
    () => layoutOf(columns, items, getId, getColumn),
    [columns, items, getId, getColumn],
  );
  const byId = useMemo(() => new Map(items.map((i) => [getId(i), i])), [items, getId]);

  // The layout while dragging; then the saved-or-saving move until newer data arrives.
  const [dragLayout, setDragLayout] = useState<Layout | null>(null);
  const [optimistic, setOptimistic] = useState<{ layout: Layout; base: Layout } | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const dragStart = useRef<{ columnId: string; index: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const settled =
    optimistic && (inFlight > 0 || optimistic.base === fromProps) ? optimistic.layout : fromProps;
  const layout = dragLayout ?? settled;
  const layoutRef = useRef(layout);
  useEffect(() => {
    layoutRef.current = layout;
  });
  const busy = inFlight > 0;

  // After a menu move the card sits under another parent: give focus back to its menu.
  useEffect(() => {
    if (!focusId || !boardRef.current) return;
    boardRef.current
      .querySelector<HTMLElement>(`[data-card-id="${CSS_ESCAPE(focusId)}"] [data-kanban-menu]`)
      ?.focus();
    setFocusId(null);
  }, [focusId, layout]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const titleOf = (columnId: string) => columns.find((c) => c.id === columnId)?.title ?? columnId;
  const labelOf = (id: UniqueIdentifier) => {
    const item = byId.get(String(id));
    return item ? getLabel(item) : String(id);
  };
  const placeOn = (id: UniqueIdentifier, over: UniqueIdentifier) => {
    const drop = dropOn(layoutRef.current, String(id), over);
    return drop
      ? { column: titleOf(drop.columnId), position: drop.index + 1 }
      : { column: "", position: 0 };
  };

  async function commit(id: string, move: KanbanMove, next: Layout) {
    setFailed(null);
    setOptimistic({ layout: next, base: fromProps });
    setInFlight((n) => n + 1);
    try {
      if ((await onMove(move)) === false) setOptimistic(null);
    } catch {
      setOptimistic(null);
      setFailed(id);
    } finally {
      setInFlight((n) => n - 1);
    }
  }

  function moveBy(id: string, columnId: string, index: number, refocus: boolean) {
    if (busy) return;
    const next = moveInLayout(layout, id, columnId, index);
    void commit(id, { id, columnId, index: next[columnId]!.indexOf(id) }, next);
    if (refocus) setFocusId(id);
  }

  function onDragStart({ active }: DragStartEvent) {
    const columnId = columnOf(layout, active.id);
    if (!columnId) return;
    dragStart.current = { columnId, index: layout[columnId]!.indexOf(String(active.id)) };
    setActiveId(String(active.id));
    setDragLayout(layout);
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over || !dragStart.current) return;
    const l = layoutRef.current;
    if (columnOf(l, active.id) === columnOf(l, over.id)) return;
    const drop = dropOn(l, String(active.id), over.id);
    if (!drop) return;
    layoutRef.current = drop.layout;
    setDragLayout(drop.layout);
  }

  function endDrag() {
    dragStart.current = null;
    setActiveId(null);
    setDragLayout(null);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const start = dragStart.current;
    const drop = over ? dropOn(layoutRef.current, String(active.id), over.id) : undefined;
    endDrag();
    if (!start || !drop || busy) return;
    if (drop.columnId === start.columnId && drop.index === start.index) return;
    if (columns.find((c) => c.id === drop.columnId)?.locked) return;
    const id = String(active.id);
    void commit(id, { id, columnId: drop.columnId, index: drop.index }, drop.layout);
  }

  const activeItem = activeId ? byId.get(activeId) : undefined;

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={endDrag}
      accessibility={{
        screenReaderInstructions: { draggable: t("instructions") },
        announcements: {
          onDragStart: ({ active }) => t("pickedUp", { item: labelOf(active.id) }),
          // Over itself only right after pick-up: keep the "picked up" message.
          onDragOver: ({ active, over }) =>
            over && over.id !== active.id
              ? t("over", { item: labelOf(active.id), ...placeOn(active.id, over.id) })
              : undefined,
          onDragEnd: ({ active, over }) =>
            over
              ? t("dropped", { item: labelOf(active.id), ...placeOn(active.id, over.id) })
              : t("cancelled", { item: labelOf(active.id) }),
          onDragCancel: ({ active }) => t("cancelled", { item: labelOf(active.id) }),
        },
      }}
    >
      <div
        ref={boardRef}
        role="region"
        aria-label={ariaLabel}
        aria-busy={busy || undefined}
        tabIndex={0}
        data-slot="kanban-board"
        className={cn("flex gap-4 overflow-x-auto pb-2", className)}
      >
        {columns.map((column, ci) => {
          const ids = layout[column.id] ?? [];
          return (
            <Column key={column.id} column={column} count={ids.length}>
              <SortableContext
                id={`${COLUMN}${column.id}`}
                items={ids}
                strategy={verticalListSortingStrategy}
              >
                <ul className="flex min-h-16 flex-col gap-2">
                  {ids.map((id, index) => {
                    const item = byId.get(id);
                    if (!item) return null;
                    const movable = canMove ? canMove(item) : true;
                    const label = getLabel(item);
                    return (
                      <SortableCard key={id} id={id} label={label} movable={movable} locked={busy}>
                        <div className="min-w-0 flex-1">{renderCard(item)}</div>
                        {movable && (
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              data-kanban-menu=""
                              aria-label={t("moveMenu", { item: label })}
                              className={iconButton}
                            >
                              <EllipsisVertical className="size-4" aria-hidden />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                              <DropdownMenuItem
                                disabled={busy || index === 0}
                                onClick={() => moveBy(id, column.id, index - 1, false)}
                              >
                                <ArrowUp aria-hidden />
                                {t("moveUp")}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={busy || index === ids.length - 1}
                                onClick={() => moveBy(id, column.id, index + 1, false)}
                              >
                                <ArrowDown aria-hidden />
                                {t("moveDown")}
                              </DropdownMenuItem>
                              {columns.length > 1 && <DropdownMenuSeparator />}
                              {columns.map((target, ti) =>
                                ti === ci || target.locked ? null : (
                                  <DropdownMenuItem
                                    key={target.id}
                                    disabled={busy}
                                    onClick={() =>
                                      moveBy(id, target.id, (layout[target.id] ?? []).length, true)
                                    }
                                  >
                                    <ArrowRight aria-hidden />
                                    {t("moveToColumn", { column: target.title })}
                                  </DropdownMenuItem>
                                ),
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </SortableCard>
                    );
                  })}
                </ul>
              </SortableContext>
              {ids.length === 0 && (
                <p className="px-1 text-secondary text-text-muted">{t("empty")}</p>
              )}
            </Column>
          );
        })}
      </div>
      <p role="status" className="sr-only">
        {failed ? t("moveFailed", { item: labelOf(failed) }) : ""}
      </p>
      <DragOverlay>
        {activeItem ? (
          <div className="flex items-start gap-1 rounded-md border border-primary bg-surface-raised p-2 shadow-overlay">
            <span className={iconButton} aria-hidden>
              <GripVertical className="size-4" />
            </span>
            <div className="min-w-0 flex-1">{renderCard(activeItem)}</div>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

const CSS_ESCAPE = (value: string) =>
  typeof globalThis.CSS?.escape === "function"
    ? globalThis.CSS.escape(value)
    : value.replace(/["\\]/g, "\\$&");

function Column({
  column,
  count,
  children,
}: {
  column: KanbanColumn;
  count: number;
  children: ReactNode;
}) {
  const t = useTranslations("ui.kanban");
  const { setNodeRef, isOver } = useDroppable({ id: `${COLUMN}${column.id}` });
  const headingId = useId();
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-labelledby={headingId}
      data-testid={`kanban-column-${column.id}`}
      className={cn(
        "flex w-72 shrink-0 flex-col gap-3 rounded-lg border border-border bg-surface-muted p-3",
        isOver && "border-primary",
      )}
    >
      <h3 id={headingId} className="flex items-center justify-between gap-2 text-label text-text">
        <span className="truncate">{column.title}</span>
        <span className="text-secondary text-text-muted">
          <span aria-hidden>{count}</span>
          <span className="sr-only">{t("count", { count })}</span>
        </span>
      </h3>
      {children}
    </div>
  );
}

function SortableCard({
  id,
  label,
  movable,
  locked,
  children,
}: {
  id: string;
  label: string;
  movable: boolean;
  /** A move is being saved: no new drag until it settles. */
  locked: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("ui.kanban");
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: !movable || locked });
  return (
    <li
      ref={setNodeRef}
      data-testid="kanban-card"
      data-card-id={id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-start gap-1 rounded-md border border-border bg-surface-raised p-2",
        isDragging && "opacity-50",
      )}
    >
      {movable && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t("dragHandle", { item: label })}
          className={cn(iconButton, "cursor-grab touch-none active:cursor-grabbing")}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
      )}
      {children}
    </li>
  );
}
