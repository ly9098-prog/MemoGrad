import type { ChangeEventHandler, RefObject } from "react";
import { CSS } from "@dnd-kit/utilities";
import { Upload, X } from "lucide-react";
import { hasVisualSegments, isImageSegmentType, getSegmentTypeLabel, reorderSegmentUp, reorderSegmentDown, deleteSegmentAtIndex, updateSegOptionKey, type SegmentData } from "@/lib/segment-utils";
import { SortableList, useSortableItem } from "@/components/ui/sortable";
import type { useReviewSegmentDrag } from "../hooks/use-review-segment-drag";

type EditorProps = {
  segments: SegmentData[] | null;
  options: Array<{ key: string }>;
  uploading: number;
  drag: ReturnType<typeof useReviewSegmentDrag>;
  inputRef: RefObject<HTMLInputElement | null>;
  onFileChange: ChangeEventHandler<HTMLInputElement>;
  onChange: (segments: SegmentData[]) => void;
  onReplace: (index: number) => void;
};
type CardProps = Omit<EditorProps, "segments" | "inputRef" | "onFileChange"> & {
  segs: SegmentData[];
  seg: SegmentData;
  si: number;
};

function SegmentReorder({
  segs,
  si,
  onChange,
  dragHandleRef,
  dragAttributes,
  dragListeners,
}: CardProps & {
  dragHandleRef: (element: HTMLDivElement | null) => void;
  dragAttributes: ReturnType<typeof useSortableItem>["attributes"];
  dragListeners: ReturnType<typeof useSortableItem>["listeners"];
}) {
  return (
    <div className="flex shrink-0 flex-col gap-0.5 pt-0.5">
      <div
        ref={dragHandleRef}
        {...dragAttributes}
        {...dragListeners}
        className="flex h-5 items-center justify-center text-border"
        style={{ cursor: "grab", touchAction: "none" }}
        title="拖拽排序"
        aria-label="拖拽调整视觉片段顺序"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><circle cx="2" cy="2" r="1.2"/><circle cx="8" cy="2" r="1.2"/><circle cx="2" cy="5" r="1.2"/><circle cx="8" cy="5" r="1.2"/><circle cx="2" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/></svg>
      </div>
      <button
        type="button"
        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/70 transition-all hover:bg-warning-light hover:text-warning-foreground disabled:opacity-20 disabled:hover:bg-transparent disabled:hover:text-muted-foreground/70"
        disabled={si === 0}
        onClick={() => {
          onChange(reorderSegmentUp(segs, si));
        }}
        title="上移"
      ><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m18 15-6-6-6 6"/></svg></button>
      <button
        type="button"
        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/70 transition-all hover:bg-warning-light hover:text-warning-foreground disabled:opacity-20 disabled:hover:bg-transparent disabled:hover:text-muted-foreground/70"
        disabled={si >= segs.length - 1}
        onClick={() => {
          onChange(reorderSegmentDown(segs, si));
        }}
        title="下移"
      ><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m6 9 6 6 6-6"/></svg></button>
    </div>
  );
}

function SegmentAssignment({ segs, si, seg, options, onChange }: CardProps) {
  const segLabel = getSegmentTypeLabel(String(seg.type ?? "").toLowerCase());
  return (
    <div className="flex items-center gap-2 mb-2">
      <span className="rounded-full bg-warning-light px-2 py-0.5 text-[10px] font-bold text-warning-foreground">{segLabel}</span>
      <select
        className="rounded-lg border border-border bg-card/90 px-2 py-1 text-[10px] font-medium text-foreground outline-none transition focus:border-warning focus:ring-2 focus:ring-warning/15"
        value={String(seg.option_key ?? "")}
        onChange={(e) => {
          const val = e.target.value;
          onChange(updateSegOptionKey(segs, si, val));
        }}
      >
        <option value="">归属：题干</option>
        {options.map((o) => (
          <option key={o.key} value={o.key}>归属：选项 {o.key}</option>
        ))}
      </select>
      <span className="ml-auto text-[9px] text-muted-foreground/70">{si + 1}/{segs.length}</span>
    </div>
  );
}

function SegmentImage(props: CardProps) {
  const { seg, si, uploading, onReplace } = props;
  const segLabel = getSegmentTypeLabel(String(seg.type ?? "").toLowerCase());
  return (
    <div className="min-w-0 flex-1">
      <SegmentAssignment {...props} />
      {seg.url ? (
        <div className="seg-image-preview overflow-hidden rounded-xl border border-border/60 bg-muted/30">
          {/* eslint-disable-next-line @next/next/no-img-element -- runtime imported segment image asset */}
          <img src={String(seg.url)} alt={String(seg.alt ?? segLabel)} className="max-h-32 max-w-full object-contain" />
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-warning/30 bg-warning-light/40 px-3 py-3 text-center text-[10px] font-medium text-warning-foreground">暂无图片</div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-card px-2.5 py-1 text-[10px] font-medium text-muted-foreground transition-all hover:border-primary hover:text-accent-foreground disabled:opacity-40"
          disabled={uploading === si}
          onClick={() => {
            onReplace(si);
          }}
        >
          {uploading === si ? (
            <><span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" /> 上传中…</>
          ) : (
            <><Upload className="h-3 w-3" /> 替换图片</>
          )}
        </button>
      </div>
    </div>
  );
}

function SegmentCard(props: CardProps) {
  const { segs, seg, si, onChange } = props;
  const sortable = useSortableItem(si);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = sortable;
  const segType = String(seg.type ?? "").toLowerCase();
  const isImageSeg = isImageSegmentType(segType);
  if (!isImageSeg && segType !== "newline") return null;
  const _isDragging = isDragging || props.drag.dragIndex === si;
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition ?? undefined,
        zIndex: isDragging ? 20 : undefined,
      }}
      className={`${sortable.itemClassName ?? ""} seg-card relative flex items-start gap-2.5 rounded-xl border bg-card p-3 ${
        _isDragging
          ? "dragging border-warning shadow-lg"
          : "border-border/50"
      } ${props.drag.overIndex === si && !_isDragging ? "drop-target" : ""}`}
    >
      <SegmentReorder
        {...props}
        dragHandleRef={(element) => setActivatorNodeRef(element)}
        dragAttributes={attributes}
        dragListeners={listeners}
      />
      {isImageSeg ? (
        <SegmentImage {...props} />
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="h-px flex-1 bg-border/40" />
          <span className="text-[10px] font-medium text-muted-foreground/70">换行</span>
          <div className="h-px flex-1 bg-border/40" />
        </div>
      )}
      <button
        type="button"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground/70 transition-all hover:bg-destructive-light hover:text-destructive"
        onClick={() => {
          const next = deleteSegmentAtIndex(segs, si);
          onChange(next);
        }}
        title="删除此片段"
      ><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}

export function ReviewVisualSegmentEditor({
  segments: segs, inputRef, onFileChange, ...cardProps
}: EditorProps) {
  if (!segs || !hasVisualSegments(segs)) return null;
  const visibleIndices = segs.flatMap((segment, index) => {
    const type = String(segment.type ?? "").toLowerCase();
    return isImageSegmentType(type) || type === "newline" ? [index] : [];
  });
  return (
    <section className="animate-fade-up drawer-section-delay-3 rounded-2xl border border-border/80 bg-gradient-to-br from-card via-card to-warning-light/30 p-5 shadow-[var(--shadow-card)]">
      <div className="seg-section-header mb-5 flex items-center gap-2.5 pb-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-warning-light shadow-sm">
          <svg className="h-3.5 w-3.5 text-warning-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
        </span>
        <div>
          <p className="text-xs font-bold text-foreground">视觉片段编辑器</p>
          <p className="text-[10px] text-muted-foreground/70">拖拽排序 · 归属选项 · 替换图片</p>
        </div>
      </div>
      <div className="space-y-2">
        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" ref={inputRef} onChange={onFileChange} />
        <SortableList
          items={visibleIndices}
          onDragStart={(index) => cardProps.drag.start(Number(index))}
          onDragOver={(_active, over) => {
            if (over === null) cardProps.drag.leave();
            else cardProps.drag.over(Number(over));
          }}
          onMove={(_active, over) => cardProps.drag.drop(Number(over))}
          onDragEnd={() => cardProps.drag.end()}
          onDragCancel={() => cardProps.drag.end()}
        >
          {visibleIndices.map((si) => (
            <SegmentCard
              key={si}
              {...cardProps}
              segs={segs}
              seg={segs[si]}
              si={si}
            />
          ))}
        </SortableList>
      </div>
      {segs.length === 0 || !segs.some((segment) => isImageSegmentType(String(segment.type ?? ""))) ? (
        <p className="mt-3 text-center text-[10px] italic text-muted-foreground/70">— 无可编辑的视觉片段 —</p>
      ) : null}
    </section>
  );
}
