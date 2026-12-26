import { useRef, useState } from "react";
import { moveSegment, type SegmentData } from "@/lib/segment-utils";

export function useReviewSegmentDrag(segments: SegmentData[] | null, onChange: (next: SegmentData[]) => void) {
  const sourceIndex = useRef(-1);
  const [dragIndex, setDragIndex] = useState(-1);
  const [overIndex, setOverIndex] = useState(-1);
  const end = () => {
    setDragIndex(-1);
    setOverIndex(-1);
  };
  return {
    dragIndex,
    overIndex,
    start: (index: number) => {
      sourceIndex.current = index;
      setDragIndex(index);
    },
    over: (index: number) => {
      if (sourceIndex.current !== index) setOverIndex(index);
    },
    leave: () => setOverIndex(-1),
    drop: (index: number) => {
      const from = sourceIndex.current;
      end();
      if (from >= 0 && index >= 0 && from !== index && segments) {
        onChange(moveSegment(segments, from, index));
      }
    },
    end,
  };
}
