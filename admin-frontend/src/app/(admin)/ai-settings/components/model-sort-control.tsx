"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  type DraggableAttributes,
  type DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { useOutsideClick } from "@/lib/use-outside-click";
import styles from "./model-workbench.module.css";

export function ModelSortControl({
  modelId,
  name,
  first,
  last,
  isDragging,
  onMove,
  dragHandleRef,
  dragAttributes,
  dragListeners,
}: {
  modelId: number;
  name: string;
  first: boolean;
  last: boolean;
  isDragging: boolean;
  onMove: (direction: -1 | 1) => void;
  dragHandleRef: (element: HTMLButtonElement | null) => void;
  dragAttributes: DraggableAttributes;
  dragListeners: DraggableSyntheticListeners | undefined;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const suppressNextClickRef = useRef(false);
  useOutsideClick(containerRef, open, () => setOpen(false), "pointerdown");

  return (
    <div
      ref={containerRef}
      className={styles.sortControl}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
          handleRef.current?.focus();
        }
      }}
    >
      <button
        ref={(element) => {
          handleRef.current = element;
          dragHandleRef(element);
        }}
        type="button"
        {...dragAttributes}
        {...dragListeners}
        disabled={first && last}
        className={styles.dragHandle}
        aria-label={`调整 ${name} 的顺序`}
        aria-describedby="model-order-help"
        aria-expanded={open}
        aria-controls={`model-sort-${modelId}`}
        aria-keyshortcuts="ArrowUp ArrowDown"
        title="拖动排序，或点击调整位置"
        onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
          dragListeners?.onPointerDown?.(event);
          if (open) {
            suppressNextClickRef.current = true;
            setOpen(false);
          }
        }}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          setOpen((current) => !current);
        }}
        onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
          dragListeners?.onKeyDown?.(event);
          // During dragging the sensor owns arrows; only drop may persist order.
          if (!isDragging && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
            event.preventDefault();
            onMove(event.key === "ArrowUp" ? -1 : 1);
          }
        }}
      >
        <GripVertical className="h-4 w-4" aria-hidden="true" />
      </button>
      {open ? (
        <div id={`model-sort-${modelId}`} className={styles.sortPopover} role="group" aria-label={`移动 ${name}`}>
          <button type="button" onClick={() => onMove(-1)} disabled={first}>
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            上移
          </button>
          <button type="button" onClick={() => onMove(1)} disabled={last}>
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            下移
          </button>
        </div>
      ) : null}
    </div>
  );
}
