"use client";

import { useRef, useState } from "react";
import { CircleHelp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import styles from "./knowledge-practice.module.css";

const HELP_ID = "knowledge-scope-help";

export function KnowledgeHelp() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef(false);
  return <Popover
    open={open}
    onOpenChange={(nextOpen) => {
      setOpen(nextOpen);
      if (!nextOpen && returnFocusRef.current) {
        window.requestAnimationFrame(() => {
          triggerRef.current?.focus();
          returnFocusRef.current = false;
        });
      }
    }}
  >
    <PopoverTrigger asChild>
      <button
        ref={triggerRef}
        type="button"
        className={styles.helpButton}
        aria-label="查看当前范围统计口径"
        aria-controls={HELP_ID}
        aria-haspopup="dialog"
        data-knowledge-help
      >
        <CircleHelp size={16} aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent
      id={HELP_ID}
      side="bottom"
      align="end"
      sideOffset={8}
      collisionPadding={12}
      className={styles.helpPopover}
      role="dialog"
      aria-label="当前范围统计口径"
      onEscapeKeyDown={() => {
        returnFocusRef.current = true;
      }}
      onCloseAutoFocus={(event) => {
        if (!returnFocusRef.current) return;
        event.preventDefault();
        triggerRef.current?.focus();
      }}
    >
      <div className={styles.helpBody}>
        <div className={styles.helpHeading}>
          <CircleHelp size={16} aria-hidden="true" />
          <h3>统计口径</h3>
        </div>
        <dl className={styles.helpList}>
          <div>
            <dt>目录关联题量</dt>
            <dd>按当前考纲目录关联并去重统计，包含子知识点；不等同于本次实际发题数。</dd>
          </div>
          <div>
            <dt>知识点可靠覆盖</dt>
            <dd>沿用学习看板口径，仅统计达到可靠阈值的知识点，并沿当前目录范围聚合。</dd>
          </div>
          <div>
            <dt>答题记录</dt>
            <dd>按每次作答在关联知识点下累计观测次数，不按题目去重；父范围已包含子节点，同一道题关联多个知识点时会分别计入。</dd>
          </div>
          <div>
            <dt>当前范围</dt>
            <dd>由科目与所选知识点决定；搜索和列表筛选不改变本范围统计，实际发题以练习服务返回为准。</dd>
          </div>
        </dl>
      </div>
    </PopoverContent>
  </Popover>;
}
