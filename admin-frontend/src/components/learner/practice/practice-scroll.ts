"use client";

import { useLayoutEffect } from "react";

export function practiceQuestionDomId(questionId: number) {
  return `practice-question-${questionId}`;
}

type ScrollTarget = HTMLElement | Window;

/**
 * The admin shell scrolls an inner `<main>` element instead of the window, so
 * practice views must resolve the nearest scrollable ancestor.
 */
export function findScrollTarget(element: HTMLElement | null): ScrollTarget {
  let current = element?.parentElement ?? null;
  while (current) {
    const overflowY = window.getComputedStyle(current).overflowY;
    if (
      overflowY === "auto" ||
      overflowY === "scroll" ||
      overflowY === "overlay"
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return window;
}

function scrollTopOf(target: ScrollTarget) {
  return target instanceof HTMLElement ? target.scrollTop : window.scrollY;
}

function scrollTargetTo(
  target: ScrollTarget,
  top: number,
  behavior: ScrollBehavior,
) {
  const resolved =
    behavior === "smooth" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : behavior;
  if (target instanceof HTMLElement) {
    target.scrollTo({ top, behavior: resolved });
  } else {
    window.scrollTo({ top, behavior: resolved });
  }
}

export function scrollPracticeToTop(
  rootSelector: string,
  behavior: ScrollBehavior = "auto",
) {
  const root = document.querySelector<HTMLElement>(rootSelector);
  scrollTargetTo(findScrollTarget(root), 0, behavior);
}

export function scrollPracticeQuestionIntoView(
  questionId: number,
  behavior: ScrollBehavior = "smooth",
) {
  const element = document.getElementById(practiceQuestionDomId(questionId));
  scrollPracticeElementIntoView(element, behavior);
}

/** Scroll one practice panel inside its owning shell, accounting for its header. */
export function scrollPracticeElementIntoView(
  element: HTMLElement | null,
  behavior: ScrollBehavior = "smooth",
) {
  if (!element) return;
  const target = findScrollTarget(element);
  const targetTop =
    target instanceof HTMLElement ? target.getBoundingClientRect().top : 0;
  const scrollMargin =
    Number.parseFloat(window.getComputedStyle(element).scrollMarginTop) || 0;
  const top = Math.max(
    0,
    scrollTopOf(target) +
      element.getBoundingClientRect().top -
      targetTop -
      scrollMargin,
  );
  scrollTargetTo(target, top, behavior);
}

/** Reset scroll when a practice view opens, avoiding inherited setup/session scroll. */
export function useResetPracticeScrollOnMount(rootSelector: string) {
  useLayoutEffect(() => {
    scrollPracticeToTop(rootSelector, "auto");
  }, [rootSelector]);
}
