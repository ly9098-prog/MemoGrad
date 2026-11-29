"use client";

import type { KeyboardEvent } from "react";
import styles from "../learning-analytics.module.css";

export type LearningTabItem<T extends string> = {
  value: T;
  label: string;
};

export function learningTabId(prefix: string, value: string) {
  return `${prefix}-tab-${value}`;
}

export function LearningTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  idPrefix,
  panelId,
}: {
  items: LearningTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  idPrefix: string;
  panelId: string;
}) {
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + items.length) % items.length;
    else if (event.key === "ArrowRight") nextIndex = (index + 1) % items.length;
    const next = items[nextIndex];
    onChange(next.value);
    requestAnimationFrame(() => {
      document.getElementById(learningTabId(idPrefix, next.value))?.focus();
    });
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={styles.tabList}
    >
      {items.map((item, index) => (
        <button
          key={item.value}
          id={learningTabId(idPrefix, item.value)}
          type="button"
          role="tab"
          aria-selected={value === item.value}
          aria-controls={panelId}
          tabIndex={value === item.value ? 0 : -1}
          onClick={() => onChange(item.value)}
          onKeyDown={(event) => moveFocus(event, index)}
          className={styles.tabButton}
          data-active={value === item.value}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
