"use client";
/*
 * ArrangeGrid (ADR-117, ADR-032): blocks on a six-column grid that a person
 * may put in their own order. While `editing`, each block gets a bar with a
 * drag handle (mouse, touch and keyboard through @dnd-kit), Move buttons and
 * Hide, and its content can't be pressed. The order lives with the caller.
 */
import {
  closestCenter,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  type SortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { ArrowDown, ArrowUp, EyeOff, GripVertical } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";

import { cn } from "../lib/cn";

export interface ArrangeItem {
  id: string;
  /** Short name of the block, for its bar and screen readers. */
  label: string;
  /** Columns of six on a wide screen; a phone shows one column. */
  span: 2 | 3 | 6;
  content: ReactNode;
}

export interface ArrangeGridProps {
  items: readonly ArrangeItem[];
  editing: boolean;
  /** The block takes the place `index` (from 0) among the others. */
  onMove: (id: string, index: number) => void;
  onHide: (id: string) => void;
  "aria-label": string;
}

const SPAN = { 2: "xl:col-span-2", 3: "xl:col-span-3", 6: "xl:col-span-6" } as const;
/** The block under the pointer, whatever the dragged one's size; the nearest one for the keyboard. */
const underPointer: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);
/** Blocks differ in size, so they stay put while one is dragged; the target is outlined. */
const stay: SortingStrategy = () => null;

const barButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover max-md:size-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 [&_svg]:size-4";

export function ArrangeGrid({
  items,
  editing,
  onMove,
  onHide,
  "aria-label": ariaLabel,
}: ArrangeGridProps) {
  const t = useTranslations("ui.arrange");
  const contextId = useId();
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const labelOf = (id: UniqueIdentifier) => items.find((i) => i.id === id)?.label ?? "";
  const placeOf = (id: UniqueIdentifier) => items.findIndex((i) => i.id === id) + 1;

  if (!editing) {
    return (
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-6">
        {items.map((item) => (
          <div
            key={item.id}
            data-block={item.id}
            className={cn("flex min-w-0 flex-col [&>[data-slot=card]]:flex-1", SPAN[item.span])}
          >
            {item.content}
          </div>
        ))}
      </div>
    );
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    if (over && over.id !== active.id) onMove(String(active.id), placeOf(over.id) - 1);
  }

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={underPointer}
      onDragStart={({ active }) => setActiveId(String(active.id))}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
      accessibility={{
        screenReaderInstructions: { draggable: t("instructions") },
        announcements: {
          onDragStart: ({ active }) => t("pickedUp", { item: labelOf(active.id) }),
          onDragOver: ({ active, over }) =>
            over && over.id !== active.id
              ? t("over", { item: labelOf(active.id), position: placeOf(over.id) })
              : undefined,
          onDragEnd: ({ active, over }) =>
            over
              ? t("dropped", { item: labelOf(active.id), position: placeOf(over.id) })
              : t("cancelled", { item: labelOf(active.id) }),
          onDragCancel: ({ active }) => t("cancelled", { item: labelOf(active.id) }),
        },
      }}
    >
      <SortableContext items={items.map((i) => i.id)} strategy={stay}>
        <ol aria-label={ariaLabel} className="grid grid-cols-1 gap-4 xl:grid-cols-6">
          {items.map((item, index) => (
            <Block
              key={item.id}
              item={item}
              first={index === 0}
              last={index === items.length - 1}
              onStep={(by) => onMove(item.id, index + by)}
              onHide={() => onHide(item.id)}
            />
          ))}
        </ol>
      </SortableContext>
      <DragOverlay>
        {activeId ? (
          <div className="flex w-fit items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-2 text-label shadow-overlay">
            <GripVertical aria-hidden className="size-4 text-text-muted" />
            {labelOf(activeId)}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function Block({
  item,
  first,
  last,
  onStep,
  onHide,
}: {
  item: ArrangeItem;
  first: boolean;
  last: boolean;
  onStep: (by: 1 | -1) => void;
  onHide: () => void;
}) {
  const t = useTranslations("ui.arrange");
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging, isOver } =
    useSortable({ id: item.id });
  return (
    <li
      ref={setNodeRef}
      data-block={item.id}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border border-dashed border-border-strong p-2",
        SPAN[item.span],
        isDragging && "opacity-50",
        isOver && !isDragging && "border-solid border-primary bg-primary-subtle",
      )}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t("drag", { item: item.label })}
          className={cn(barButton, "cursor-grab touch-none")}
        >
          <GripVertical aria-hidden />
        </button>
        <span className="min-w-0 flex-1 truncate text-label text-text">{item.label}</span>
        {/* aria-disabled, not disabled: the button keeps the focus at either end. */}
        <button
          type="button"
          aria-disabled={first}
          aria-label={t("earlier", { item: item.label })}
          className={barButton}
          onClick={() => (first ? undefined : onStep(-1))}
        >
          <ArrowUp aria-hidden />
        </button>
        <button
          type="button"
          aria-disabled={last}
          aria-label={t("later", { item: item.label })}
          className={barButton}
          onClick={(event) => {
            if (last) return;
            onStep(1);
            // The browser drops the focus of an element that is moved down the page.
            const button = event.currentTarget;
            requestAnimationFrame(() => button.focus());
          }}
        >
          <ArrowDown aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t("hide", { item: item.label })}
          className={barButton}
          onClick={onHide}
        >
          <EyeOff aria-hidden />
        </button>
      </div>
      <div inert className="flex min-w-0 flex-1 flex-col [&>[data-slot=card]]:flex-1">
        {item.content}
      </div>
    </li>
  );
}
