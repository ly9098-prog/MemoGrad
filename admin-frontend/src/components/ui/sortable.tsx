"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  sortableKeyboardCoordinates,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useId } from "react";
import { cn } from "@/lib/utils";
import styles from "./interaction.module.css";

export type SortableId = string | number;

export function SortableList<T extends SortableId>({
  items,
  onMove,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDragCancel,
  restrictToParent,
  children,
}: {
  items: T[];
  onMove: (sourceId: T, targetId: T) => void;
  onDragStart?: (activeId: T) => void;
  onDragOver?: (activeId: T, overId: T | null) => void;
  onDragEnd?: (activeId: T, overId: T | null) => void;
  onDragCancel?: () => void;
  restrictToParent?: boolean;
  children: React.ReactNode;
}) {
  const contextId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const idOf = (value: unknown): T | null => {
    if (typeof value !== "string" && typeof value !== "number") return null;
    return items.find((item) => item === value) ?? null;
  };

  function handleDragStart(event: DragStartEvent) {
    const activeId = idOf(event.active.id);
    if (activeId !== null) onDragStart?.(activeId);
  }

  function handleDragOver(event: DragOverEvent) {
    const activeId = idOf(event.active.id);
    if (activeId !== null) onDragOver?.(activeId, idOf(event.over?.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    const activeId = idOf(event.active.id);
    const overId = idOf(event.over?.id);
    if (activeId !== null && overId !== null && activeId !== overId) {
      onMove(activeId, overId);
    }
    if (activeId !== null) onDragEnd?.(activeId, overId);
  }

  function handleDragCancel() {
    onDragCancel?.();
  }

  const modifiers: Modifier[] | undefined = restrictToParent
    ? [
        ({ transform, draggingNodeRect, containerNodeRect }) => {
          if (!draggingNodeRect || !containerNodeRect) return transform;
          return {
            ...transform,
            x: Math.min(
              Math.max(transform.x, containerNodeRect.left - draggingNodeRect.left),
              containerNodeRect.right - draggingNodeRect.right,
            ),
            y: Math.min(
              Math.max(transform.y, containerNodeRect.top - draggingNodeRect.top),
              containerNodeRect.bottom - draggingNodeRect.bottom,
            ),
          };
        },
      ]
    : undefined;

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={modifiers}
      accessibility={{
        screenReaderInstructions: {
          draggable: "按空格键开始排序，使用方向键移动，再按空格键确认，按 Escape 取消。",
        },
      }}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

export function useSortableItem<T extends SortableId>(id: T, disabled = false) {
  const sortable = useSortable({
    id,
    disabled,
    transition: { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  });
  return {
    ...sortable,
    itemClassName: cn(styles.sortable, sortable.isDragging && styles.dragging),
  };
}

export { arrayMove };
