"use client";

import { AlertCircle } from "lucide-react";
import { DirectoryPagination } from "@/components/admin/directory-controls";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import { buildPagination } from "@/lib/app-user-utils";
import styles from "../learning-analytics.module.css";

export function LearningLoading() {
  return (
    <div role="status" className={styles.loadingRows}>
      <span className="sr-only">正在加载学情数据</span>
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} aria-hidden="true" className={styles.loadingRow}>
          <span className={styles.loadingBlock} style={{ width: 48 }} />
          <span className={styles.loadingBlock} style={{ width: 140 }} />
          <span
            className={styles.loadingBlock}
            style={{ width: 72, marginLeft: "auto" }}
          />
        </div>
      ))}
    </div>
  );
}

export function LearningEmpty({ text }: { text: string }) {
  return <div className={styles.emptyState}>{text}</div>;
}

export function LearningError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className={styles.errorState}>
      <AlertCircle className="h-7 w-7 text-destructive" />
      <strong>学情数据加载失败</strong>
      <p>{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          重试
        </Button>
      ) : null}
    </div>
  );
}

export function LearningPagination({
  page,
  totalPages,
  pageSize,
  disabled,
  onPageChange,
  onPageSizeChange,
  unit = "条",
}: {
  page: number;
  totalPages: number;
  pageSize: number;
  disabled: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  unit?: string;
}) {
  const pages = Math.max(1, totalPages);
  return (
    <div className={styles.pagination}>
      <div className={styles.paginationLabel}>
        <span>每页</span>
        <CustomSelect
          aria-label="每页显示条数"
          value={String(pageSize)}
          onChange={(value) => onPageSizeChange(Number(value))}
          options={[10, 20, 50, 100].map((size) => ({
            value: String(size),
            label: `${size} ${unit}`,
          }))}
          clearable={false}
          className="h-8 w-28 bg-card text-xs"
        />
      </div>
      <DirectoryPagination
        page={page}
        totalPages={pages}
        items={buildPagination(page, pages)}
        onPageChange={onPageChange}
        label="学情明细分页"
        disabled={disabled}
      />
    </div>
  );
}
