"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bold,
  Heading2,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  LoaderCircle,
  Pilcrow,
  Quote,
  Strikethrough,
  Underline,
} from "lucide-react";
import { getErrorMessage } from "@/lib/api/errors";
import {
  NOTIFICATION_IMAGE_ACCEPT,
  NOTIFICATION_IMAGE_MAX_BYTES,
  NOTIFICATION_IMAGE_MIME_TYPES,
  blocksToEditorHtml,
  editorRootToNotificationBlocks,
  normalizeNotificationBlocks,
} from "@/lib/notifications/content";
import type { NotificationImageUploadResult } from "@/lib/notifications/compose";
import type { NotificationContentBlock } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";
import styles from "./notification-management.module.css";

type EditorState = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  unorderedList: boolean;
  orderedList: boolean;
  block: string;
};

const INITIAL_STATE: EditorState = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  unorderedList: false,
  orderedList: false,
  block: "p",
};

function queryEditorState(): EditorState {
  const commandState = (command: string) => {
    try {
      return document.queryCommandState(command);
    } catch {
      return false;
    }
  };
  let block = "p";
  try {
    block = String(document.queryCommandValue("formatBlock") || "p")
      .toLowerCase()
      .replace(/[<>]/g, "");
  } catch {
    block = "p";
  }
  if (block === "div" || block === "") block = "p";
  return {
    bold: commandState("bold"),
    italic: commandState("italic"),
    underline: commandState("underline"),
    strike: commandState("strikeThrough"),
    unorderedList: commandState("insertUnorderedList"),
    orderedList: commandState("insertOrderedList"),
    block,
  };
}

function ToolButton({
  label,
  active = false,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45",
        active && "border-primary/25 bg-card text-primary shadow-sm",
      )}
    >
      {children}
    </button>
  );
}

function escapePastedHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .join("<br>");
}

export function NotificationRichEditor({
  value,
  onChange,
  disabled,
  uploading,
  onUploadImage,
}: {
  value: NotificationContentBlock[];
  onChange: (blocks: NotificationContentBlock[]) => void;
  disabled: boolean;
  uploading: boolean;
  onUploadImage: (file: File) => Promise<NotificationImageUploadResult | null>;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastEmittedRef = useRef("");
  const [state, setState] = useState<EditorState>(INITIAL_STATE);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(!value.length);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const serialized = JSON.stringify(normalizeNotificationBlocks(value));
    if (serialized === lastEmittedRef.current) return;
    lastEmittedRef.current = serialized;
    editor.innerHTML = blocksToEditorHtml(value);
    setEmpty(serialized === "[]");
  }, [value]);

  useEffect(() => {
    function handleSelectionChange() {
      const selection = window.getSelection();
      const anchor = selection?.anchorNode;
      if (!anchor || !editorRef.current?.contains(anchor)) return;
      setState(queryEditorState());
    }
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => document.removeEventListener("selectionchange", handleSelectionChange);
  }, []);

  const emitChange = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const blocks = editorRootToNotificationBlocks(editor);
    lastEmittedRef.current = JSON.stringify(blocks);
    setEmpty(blocks.length === 0);
    onChange(blocks);
  }, [onChange]);

  function ensureSelection() {
    const editor = editorRef.current;
    if (!editor) return;
    const selection = window.getSelection();
    if (!selection) return;
    if (
      selection.rangeCount > 0 &&
      selection.anchorNode &&
      editor.contains(selection.anchorNode)
    ) {
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function runCommand(command: string, value?: string) {
    if (disabled || uploading) return;
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus({ preventScroll: true });
    ensureSelection();
    try {
      document.execCommand("styleWithCSS", false, "false");
    } catch {
      // Older browsers may not implement styleWithCSS; execCommand still works.
    }
    if (command === "formatBlock" && value) {
      const current = queryEditorState().block;
      const target = value !== "p" && current === value ? "p" : value;
      document.execCommand("formatBlock", false, target);
    } else {
      document.execCommand(command, false, value);
    }
    setState(queryEditorState());
    emitChange();
  }

  function insertImage(url: string) {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus({ preventScroll: true });
    const selection = window.getSelection();
    const saved = savedRangeRef.current;
    if (saved && editor.contains(saved.startContainer)) {
      selection?.removeAllRanges();
      selection?.addRange(saved);
    } else {
      ensureSelection();
    }
    const safeUrl = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    try {
      document.execCommand("insertHTML", false, `<img src="${safeUrl}" alt="通知图片"><br>`);
    } catch {
      editor.insertAdjacentHTML("beforeend", `<p><img src="${safeUrl}" alt="通知图片"></p>`);
    }
    savedRangeRef.current = null;
    emitChange();
  }

  function pickImage() {
    if (disabled || uploading) return;
    const selection = window.getSelection();
    if (
      selection &&
      selection.rangeCount > 0 &&
      selection.anchorNode &&
      editorRef.current?.contains(selection.anchorNode)
    ) {
      savedRangeRef.current = selection.getRangeAt(0).cloneRange();
    } else {
      savedRangeRef.current = null;
    }
    fileInputRef.current?.click();
  }

  async function handleFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || disabled || uploading) return;
    if (!NOTIFICATION_IMAGE_MIME_TYPES.has(file.type)) {
      setError("仅支持 PNG、JPEG、WebP 或 GIF 图片");
      return;
    }
    if (file.size > NOTIFICATION_IMAGE_MAX_BYTES) {
      setError("图片不能超过 5MB");
      return;
    }
    setError(null);
    try {
      const uploaded = await onUploadImage(file);
      if (uploaded?.isCurrent()) insertImage(uploaded.url);
    } catch (uploadError) {
      setError(`图片上传失败：${getErrorMessage(uploadError)}`);
    }
  }

  function handlePaste(event: React.ClipboardEvent<HTMLDivElement>) {
    if (disabled || uploading) return;
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    if (!text) return;
    document.execCommand("insertHTML", false, escapePastedHtml(text));
    emitChange();
  }

  const controlsDisabled = disabled || uploading;
  const headingActive = state.block === "h3" || state.block === "h4" || state.block === "heading";
  return (
    <div className={styles.editorShell}>
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-[12px] border border-border bg-card transition-[border-color,box-shadow] duration-200 ease-out",
          focused ? "border-ring ring-4 ring-ring/10" : "hover:border-primary/45",
          disabled && "opacity-60",
        )}
      >
        <div
          role="toolbar"
          aria-label="通知正文格式"
          className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-border/70 bg-secondary/35 px-2 py-1.5"
        >
          <ToolButton label="正文段落" active={!headingActive && state.block === "p"} disabled={controlsDisabled} onClick={() => runCommand("formatBlock", "p")}>
            <Pilcrow className="size-4" aria-hidden="true" />
          </ToolButton>
          <ToolButton label="小标题" active={headingActive} disabled={controlsDisabled} onClick={() => runCommand("formatBlock", "h3")}>
            <Heading2 className="size-4" aria-hidden="true" />
          </ToolButton>
          <ToolButton label="引用" active={state.block === "blockquote"} disabled={controlsDisabled} onClick={() => runCommand("formatBlock", "blockquote")}>
            <Quote className="size-4" aria-hidden="true" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px bg-border/80" aria-hidden="true" />
          <ToolButton label="加粗" active={state.bold} disabled={controlsDisabled} onClick={() => runCommand("bold")}>
            <Bold className="size-4" aria-hidden="true" />
          </ToolButton>
          <ToolButton label="斜体" active={state.italic} disabled={controlsDisabled} onClick={() => runCommand("italic")}>
            <Italic className="size-4" aria-hidden="true" />
          </ToolButton>
          <ToolButton label="下划线" active={state.underline} disabled={controlsDisabled} onClick={() => runCommand("underline")}>
            <Underline className="size-4" aria-hidden="true" />
          </ToolButton>
          <ToolButton label="删除线" active={state.strike} disabled={controlsDisabled} onClick={() => runCommand("strikeThrough")}>
            <Strikethrough className="size-4" aria-hidden="true" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px bg-border/80" aria-hidden="true" />
          <ToolButton label="无序列表" active={state.unorderedList} disabled={controlsDisabled} onClick={() => runCommand("insertUnorderedList")}>
            <List className="size-4" aria-hidden="true" />
          </ToolButton>
          <ToolButton label="有序列表" active={state.orderedList} disabled={controlsDisabled} onClick={() => runCommand("insertOrderedList")}>
            <ListOrdered className="size-4" aria-hidden="true" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px bg-border/80" aria-hidden="true" />
          <ToolButton label="插入图片" disabled={controlsDisabled} onClick={pickImage}>
            {uploading ? (
              <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <ImagePlus className="size-4" aria-hidden="true" />
            )}
            <span className={styles.toolbarImageLabel}>图片</span>
          </ToolButton>
          <input
            ref={fileInputRef}
            type="file"
            accept={NOTIFICATION_IMAGE_ACCEPT}
            className="sr-only"
            aria-label="上传通知图片"
            tabIndex={-1}
            onChange={handleFileSelected}
          />
        </div>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {empty && !focused ? (
            <span className="pointer-events-none absolute left-4 top-3 text-[15px] leading-7 text-muted-foreground/80">
              输入通知正文…
            </span>
          ) : null}
          <div
            ref={editorRef}
            role="textbox"
            aria-multiline="true"
            aria-label="通知正文"
            contentEditable={!disabled}
            suppressContentEditableWarning
            onInput={emitChange}
            onFocus={() => {
              setFocused(true);
              try {
                document.execCommand("styleWithCSS", false, "false");
              } catch {
                // Non-fatal: formatting still works without styleWithCSS.
              }
            }}
            onBlur={() => setFocused(false)}
            onPaste={handlePaste}
            onKeyUp={() => setState(queryEditorState())}
            onMouseUp={() => setState(queryEditorState())}
            onDrop={(event) => event.preventDefault()}
            className={cn(
              "min-h-[clamp(232px,28dvh,300px)] flex-1 overflow-y-auto px-4 py-3.5 text-[15px] leading-7 text-foreground outline-none [overflow-wrap:anywhere]",
              "[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
              "[&_h3]:my-2.5 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:my-2 [&_h4]:text-base [&_h4]:font-semibold",
              "[&_blockquote]:my-2 [&_blockquote]:border-l-[3px] [&_blockquote]:border-border [&_blockquote]:pl-3.5 [&_blockquote]:text-muted-foreground",
              "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1",
              "[&_img]:my-2 [&_img]:block [&_img]:h-auto [&_img]:max-h-64 [&_img]:w-auto [&_img]:max-w-full [&_img]:rounded-xl [&_img]:border [&_img]:border-border/70",
              "[&_strong]:font-semibold [&_em]:italic [&_u]:underline [&_s]:line-through",
              disabled && "cursor-not-allowed",
            )}
          />
        </div>
      </div>
      {uploading ? (
        <p role="status" className="mt-2 text-[12px] leading-5 text-muted-foreground">
          正在上传图片…
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-[12px] leading-5 text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
