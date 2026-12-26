import { createElement, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useReviewSegmentDrag } from "./use-review-segment-drag";

function renderHook<T>(useFeature: () => T): T {
  let result!: T;
  function Probe() {
    result = useFeature();
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return result;
}

describe("review visual segment drag", () => {
  it("keeps sortable drag state through rerenders and moves the full source segment", () => {
    const segments = [{ type: "image" }, { type: "newline" }, { type: "image" }];
    const onChange = vi.fn();
    const observed: number[][] = [];
    const actions: Array<(drag: ReturnType<typeof useReviewSegmentDrag>) => void> = [
      (drag) => drag.start(0),
      (drag) => drag.over(1),
      (drag) => drag.leave(),
      (drag) => drag.over(2),
      (drag) => drag.drop(2),
      (drag) => drag.start(1),
      (drag) => drag.end(),
    ];
    function Probe() {
      const drag = useReviewSegmentDrag(segments, onChange);
      const step = useRef(0);
      const [tick, setTick] = useState(0);
      observed.push([drag.dragIndex, drag.overIndex]);
      if (step.current < actions.length) {
        actions[step.current++](drag);
        setTick(tick + 1);
      }
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    expect(observed).toEqual([[-1, -1], [0, -1], [0, 1], [0, -1], [0, 2], [-1, -1], [1, -1], [-1, -1]]);
    expect(onChange).toHaveBeenCalledExactlyOnceWith([segments[1], segments[2], segments[0]]);
  });

  it("ignores unset and same-index sources and isolates refs across hook instances", () => {
    const segments = [{ type: "image" }, { type: "newline" }];
    const onChange = vi.fn();
    const hooks = renderHook(() => [
      useReviewSegmentDrag(segments, onChange), useReviewSegmentDrag(segments, onChange),
    ]);
    hooks[0].drop(1);
    hooks[0].start(0);
    hooks[0].drop(0);
    hooks[1].drop(1);
    expect(onChange).not.toHaveBeenCalled();
    hooks[0].drop(1);
    expect(onChange).toHaveBeenCalledExactlyOnceWith([segments[1], segments[0]]);
    expect(segments[0].type).toBe("image");
  });
});
