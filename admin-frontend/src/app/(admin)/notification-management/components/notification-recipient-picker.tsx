"use client";

import { useEffect, useState } from "react";
import { Search, UserRoundPlus, X } from "lucide-react";
import type { NotificationRecipient } from "@/lib/notifications/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RecipientLoading, RecipientResults, recipientName } from "./notification-recipient-results";

function useDebouncedText(value: string, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function SelectedRecipientChip({
  recipient,
  onRemove,
}: {
  recipient: NotificationRecipient;
  onRemove: (id: number) => void;
}) {
  const name = recipientName(recipient);
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/20 bg-accent py-1 pl-2.5 pr-1 text-xs text-accent-foreground">
      <span className="truncate">{name}</span>
      <button
        type="button"
        aria-label={`移除收件人 ${name}`}
        onClick={() => onRemove(recipient.id)}
        className="grid h-5 w-5 shrink-0 place-items-center rounded-full transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </span>
  );
}

function SelectedRecipientList({
  selectedById,
  onRemove,
  onClear,
}: {
  selectedById: Record<number, NotificationRecipient>;
  onRemove: (id: number) => void;
  onClear: () => void;
}) {
  const selected = Object.values(selectedById);
  if (selected.length === 0) return null;
  return (
    <div className="rounded-xl border border-border/70 bg-secondary/25 p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-foreground">已选择 {selected.length} 人</p>
        <button
          type="button"
          onClick={onClear}
          className="text-xs! font-medium text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          清空已选
        </button>
      </div>
      <div className="mt-2.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
        {selected.map((recipient) => (
          <SelectedRecipientChip key={recipient.id} recipient={recipient} onRemove={onRemove} />
        ))}
      </div>
    </div>
  );
}

function RecipientSearchInput({
  keyword,
  onChange,
}: {
  keyword: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        aria-label="搜索昵称或账号标识"
        type="search"
        value={keyword}
        placeholder="搜索昵称或账号标识"
        onChange={(event) => onChange(event.target.value)}
        className="pl-9"
      />
    </div>
  );
}

type Selection = Record<number, NotificationRecipient>;

function useSelection(initial: Selection) {
  const [selection, setSelection] = useState(initial);
  function remove(id: number) {
    const next = { ...selection };
    delete next[id];
    setSelection(next);
  }

  function toggle(recipient: NotificationRecipient) {
    if (selection[recipient.id]) remove(recipient.id);
    else setSelection({ ...selection, [recipient.id]: recipient });
  }

  return { selection, toggle, remove, clear: () => setSelection({}) };
}

function RecipientDialog({
  initial, onApply, onCancel,
}: {
  initial: Selection;
  onApply: (selection: Selection) => void;
  onCancel: () => void;
}) {
  const { selection, toggle, remove, clear } = useSelection(initial);
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const search = keyword.trim();
  const debounced = useDebouncedText(search);

  return (
    <>
      <div className="space-y-3 px-5 pt-5">
        <DialogTitle className="font-sans text-xl font-semibold">选择收件人</DialogTitle>
        <DialogDescription className="sr-only">仅展示正常账号，可跨页多选。</DialogDescription>
        <RecipientSearchInput
          keyword={keyword}
          onChange={(value) => {
            setKeyword(value);
            setPage(1);
          }}
        />
        <SelectedRecipientList selectedById={selection} onRemove={remove} onClear={clear} />
      </div>
      <div className="mx-5 my-3 flex min-h-40 flex-1 flex-col overflow-hidden rounded-xl border border-border">
        {search !== debounced ? <RecipientLoading /> : (
          <RecipientResults
            keyword={debounced}
            page={page}
            selectedById={selection}
            onToggle={toggle}
            onPageChange={setPage}
          />
        )}
      </div>
      <div className="flex justify-end gap-2 px-5 pb-5">
        <Button variant="secondary" onClick={onCancel}>取消</Button>
        <Button onClick={() => onApply(selection)}>完成选择</Button>
      </div>
    </>
  );
}

export function NotificationRecipientPicker({
  selectedById, disabled, onChange,
}: {
  selectedById: Selection;
  disabled: boolean;
  onChange: (selection: Selection) => void;
}) {
  const [open, setOpen] = useState(false);
  const recipients = Object.values(selectedById);
  const names = recipients.slice(0, 3).map(recipientName).join("、");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger disabled={disabled} className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-[10px] border border-dashed border-primary/35 bg-accent/35 px-3.5 text-[13px]! font-medium text-primary transition-[border-color,background-color] duration-200 ease-out hover:border-primary/55 hover:bg-accent/65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60">
        <UserRoundPlus className="size-4 shrink-0" aria-hidden="true" />
        <span className="shrink-0">{recipients.length ? "已选 " + recipients.length + " 人" : "选择收件人"}</span>
        {recipients.length > 0 && (
          <>
            <span className="min-w-0 flex-1 truncate text-left text-xs text-muted-foreground">{names}{recipients.length > 3 && "…"}</span>
            <span className="shrink-0 text-xs">调整</span>
          </>
        )}
      </DialogTrigger>
      <DialogContent className="admin-content-theme flex h-[min(740px,calc(100dvh-2rem))] max-w-lg flex-col rounded-[20px] p-0">
        <RecipientDialog
          initial={selectedById}
          onCancel={() => setOpen(false)}
          onApply={(selection) => {
            onChange(selection);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
