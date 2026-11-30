"use client";

import Image from "next/image";
import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Search, X } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
  suffix?: string;
  icon?: string;
  disabled?: boolean;
  /** 0 = top-level, 1+ = nested option rendered with an indent guide. */
  level?: number;
}

/**
 * Find the next enabled index in the given direction, skipping disabled options.
 */
export function getNextEnabledIndex(
  current: number,
  direction: 1 | -1,
  items: SelectOption[],
): number {
  if (items.length === 0) return -1;
  const enabledIndices = items
    .map((o, i) => (o.disabled ? -1 : i))
    .filter((i) => i >= 0);
  if (enabledIndices.length === 0) return -1;

  const currentEnabledPos = enabledIndices.indexOf(current);
  let nextPos = (currentEnabledPos + direction) % enabledIndices.length;
  if (nextPos < 0) nextPos = enabledIndices.length - 1;
  return enabledIndices[nextPos];
}

/**
 * CustomSelect — dropdown with optional search, portal rendering, keyboard nav.
 *
 * - `searchable`: renders a search input inside the dropdown for filtering options.
 * - Supports ArrowUp/Down/Home/End/Enter/Escape keyboard navigation.
 * - Disabled options are skipped during keyboard navigation.
 * - Portaled to document.body so it's never clipped by overflow parents.
 */
export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = "全部",
  searchable = false,
  searchPlaceholder = "搜索...",
  disabled,
  className,
  clearable = true,
  menuClassName,
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  clearable?: boolean;
  menuClassName?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLElement>();
  const captureTrigger = useCallback((element: HTMLDivElement | null) => {
    ref.current = element;
    setPortalContainer(
      element?.closest<HTMLElement>('[data-slot="dialog-content"]') ??
        undefined,
    );
  }, []);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dropdownEl, setDropdownEl] = useState<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selected = options.find((o) => o.value === value);
  const filtered =
    searchable && search
      ? options.filter(
          (o) =>
            o.label.toLowerCase().includes(search.toLowerCase()) ||
            o.value.toLowerCase().includes(search.toLowerCase()),
        )
      : options;
  const showIconColumn = options.some((option) => Boolean(option.icon));

  // Correct active index after filtering changes
  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(filtered.length > 0 ? 0 : -1);
    }
  }, [filtered.length, activeIndex]);

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  const selectValue = (nextValue: string) => {
    onChange(nextValue);
    close();
    ref.current?.querySelector("button")?.focus();
  };

  useEffect(() => {
    const handler = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || dropdownEl?.contains(target)) return;
      close();
    };
    document.addEventListener("pointerdown", handler, { capture: true });
    return () =>
      document.removeEventListener("pointerdown", handler, { capture: true });
  }, [close, dropdownEl]);

  useEffect(() => {
    if (!open) return;
    const escHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        ref.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("keydown", escHandler);
    return () => document.removeEventListener("keydown", escHandler);
  }, [open, close]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setActiveIndex(-1);
    } else if (searchable) {
      setTimeout(() => searchRef.current?.focus(), 50);
    }
  }, [open, searchable]);

  // Scroll active item into view
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = listRef.current?.children[activeIndex] as
      | HTMLElement
      | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === " " && e.target instanceof HTMLInputElement) return;
    if (
      (e.key === "Delete" || e.key === "Backspace") &&
      !(e.target instanceof HTMLInputElement) &&
      clearable &&
      value
    ) {
      e.preventDefault();
      onChange("");
      close();
      return;
    }
    if (e.key === "Enter") {
      if (open) {
        if (activeIndex >= 0 && activeIndex < filtered.length) {
          e.preventDefault();
          const option = filtered[activeIndex];
          if (option && !option.disabled) {
            selectValue(option.value);
          }
        }
      } else {
        e.preventDefault();
        if (!disabled) setOpen(true);
      }
      return;
    }
    if (e.key === " ") {
      e.preventDefault();
      if (!disabled) setOpen((v) => !v);
      return;
    }
    if (e.key === "Escape") {
      if (!open) return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActiveIndex(-1);
      ref.current?.querySelector("button")?.focus();
      return;
    }
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setOpen(true);
        return;
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const start = activeIndex < 0 ? -1 : activeIndex;
      setActiveIndex(getNextEnabledIndex(start, dir, filtered));
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      const first = filtered.findIndex((o) => !o.disabled);
      setActiveIndex(first >= 0 ? first : -1);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      const last = filtered
        .map((o, i) => (o.disabled ? -1 : i))
        .filter((i) => i >= 0)
        .pop();
      setActiveIndex(last ?? -1);
      return;
    }
    if (
      e.key === "Enter" &&
      activeIndex >= 0 &&
      activeIndex < filtered.length
    ) {
      e.preventDefault();
      const option = filtered[activeIndex];
      if (option && !option.disabled) {
        selectValue(option.value);
      }
      return;
    }
  };

  return (
    <div
      ref={captureTrigger}
      className="relative min-w-0"
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby}
        onClick={() => !disabled && setOpen((v) => !v)}
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-keyshortcuts={clearable && value ? "Delete Backspace" : undefined}
        className={cn(
          "inline-flex h-11 w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-[9px] border bg-card pl-3 pr-2 text-sm outline-none transition-[background-color,border-color,box-shadow] duration-150 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15 motion-reduce:transition-none",
          "cursor-pointer disabled:cursor-default disabled:opacity-50",
          open
            ? "border-primary ring-2 ring-primary/15"
            : "border-border hover:border-primary",
          className,
        )}
      >
        {selected?.icon ? (
          <Image
            src={selected.icon}
            alt=""
            width={18}
            height={18}
            className="h-[18px] w-[18px] shrink-0 object-contain"
            unoptimized
          />
        ) : null}
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-left",
            selected ? "text-foreground" : "text-muted-foreground/70",
          )}
        >
          {selected ? selected.label : placeholder}
        </span>
        {selected?.suffix && (
          <span
            className="max-w-[90px] shrink-0 truncate whitespace-nowrap text-[10px] text-muted-foreground/70"
            title={selected.suffix}
          >
            {selected.suffix}
          </span>
        )}
        {clearable && value && (
          <span
            aria-hidden="true"
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 hover:bg-border hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            aria-label="清除选择"
          >
            <X className="h-3 w-3" />
          </span>
        )}
        <svg
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground/70 transition-transform duration-200",
            open && "rotate-180",
          )}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <PortalDropdown
          container={portalContainer}
          className={menuClassName}
          id={listboxId}
          triggerRef={ref}
          setDropdownEl={setDropdownEl}
          searchable={searchable}
          search={search}
          onSearchChange={setSearch}
          searchRef={searchRef}
          filtered={filtered}
          showIconColumn={showIconColumn}
          value={value}
          onChange={selectValue}
          listRef={listRef}
          activeIndex={activeIndex}
          onActiveIndexChange={setActiveIndex}
          searchPlaceholder={searchPlaceholder}
        />
      )}
    </div>
  );
}

function PortalDropdown({
  container,
  className,
  id,
  triggerRef,
  setDropdownEl,
  searchable,
  search,
  onSearchChange,
  searchRef,
  filtered,
  showIconColumn,
  value,
  onChange,
  listRef,
  activeIndex,
  onActiveIndexChange,
  searchPlaceholder,
}: {
  container?: HTMLElement;
  className?: string;
  id: string;
  triggerRef: React.RefObject<HTMLDivElement | null>;
  setDropdownEl: (el: HTMLDivElement | null) => void;
  searchable: boolean;
  search: string;
  onSearchChange: (v: string) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  filtered: SelectOption[];
  showIconColumn: boolean;
  value: string;
  onChange: (v: string) => void;
  listRef: React.RefObject<HTMLDivElement | null>;
  activeIndex: number;
  onActiveIndexChange: (idx: number) => void;
  searchPlaceholder: string;
}) {
  const [style, setStyle] = useState<React.CSSProperties>({
    position: "fixed",
    zIndex: 9999,
    visibility: "hidden",
    minWidth: 200,
  });
  const [mounted, setMounted] = useState(false);

  useLayoutEffect(() => {
    const updatePosition = () => {
      const btn = triggerRef.current?.querySelector("button");
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      // Radix Dialog makes body siblings inert. Keep its menu inside the
      // focus scope, and account for the dialog's transformed/scrolling origin.
      const bounds = container?.getBoundingClientRect();
      const visibleTop = Math.max(0, bounds?.top ?? 0);
      const visibleBottom = Math.min(
        window.innerHeight,
        bounds?.bottom ?? window.innerHeight,
      );
      const spaceBelow = visibleBottom - rect.bottom - 12;
      const spaceAbove = rect.top - visibleTop - 12;
      const dir = spaceBelow >= spaceAbove ? "down" : "up";
      const maxH =
        dir === "down" ? Math.min(spaceBelow, 420) : Math.min(spaceAbove, 420);

      const minDropdownWidth = searchable ? 280 : Math.max(rect.width, 180);
      const dropdownWidth = Math.min(
        Math.max(rect.width, minDropdownWidth),
        Math.min(window.innerWidth, bounds?.width ?? window.innerWidth) - 16,
      );

      let top: number | undefined;
      let bottom: number | undefined;
      if (dir === "down") {
        top = rect.bottom + 4;
      } else {
        bottom = window.innerHeight - rect.top + 4;
      }

      const viewportLeft = Math.max(
        Math.max(8, (bounds?.left ?? 0) + 8),
        Math.min(
          rect.left,
          Math.min(window.innerWidth, bounds?.right ?? window.innerWidth) -
            dropdownWidth -
            8,
        ),
      );
      setStyle({
        position: container ? "absolute" : "fixed",
        zIndex: 9999,
        visibility: "visible",
        width: dropdownWidth,
        minWidth: dropdownWidth,
        maxHeight: Math.max(Math.min(maxH, window.innerHeight - 24), 96),
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        top:
          container && top !== undefined
            ? top - bounds!.top + container.scrollTop - container.clientTop
            : top,
        bottom:
          container && bottom !== undefined
            ? bounds!.bottom -
              rect.top +
              4 -
              container.scrollTop -
              container.clientTop
            : bottom,
        left: container
          ? viewportLeft -
            bounds!.left +
            container.scrollLeft -
            container.clientLeft
          : viewportLeft,
      });
    };

    updatePosition();
    requestAnimationFrame(() => setMounted(true));
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [triggerRef, searchable, container]);

  return createPortal(
    <div
      ref={(el) => setDropdownEl(el)}
      role="listbox"
      id={id}
      data-focus-passthrough
      className={cn(
        "admin-content-theme rounded-xl border border-border/80 bg-card shadow-lg transition-[transform,opacity] duration-150 motion-reduce:transition-none motion-reduce:transform-none",
        mounted ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
        className,
      )}
      style={style}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopPropagation();
          const direction = event.key === "ArrowDown" ? 1 : -1;
          onActiveIndexChange(
            getNextEnabledIndex(
              activeIndex < 0 ? -1 : activeIndex,
              direction,
              filtered,
            ),
          );
          return;
        }
        if (
          event.key === "Enter" &&
          activeIndex >= 0 &&
          activeIndex < filtered.length
        ) {
          const option = filtered[activeIndex];
          if (option && !option.disabled) {
            event.preventDefault();
            event.stopPropagation();
            onChange(option.value);
          }
        }
      }}
    >
      {searchable && (
        <div className="relative shrink-0 border-b border-border/60 p-2">
          <Search className="absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/70" />
          <input
            ref={searchRef}
            className="h-8 w-full rounded-lg border border-border bg-card pl-7 pr-2 text-xs text-foreground outline-none hover:border-primary/45 focus:border-primary"
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => {
              onSearchChange(e.target.value);
              onActiveIndexChange(-1);
            }}
          />
        </div>
      )}
      <div
        ref={listRef}
        className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden overscroll-contain p-1"
        style={{
          maxHeight: searchable ? "280px" : "420px",
          overscrollBehavior: "contain",
          touchAction: "pan-y",
        }}
        onWheelCapture={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
      >
        {filtered.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-muted-foreground/70">
            无匹配选项
          </div>
        ) : (
          filtered.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = activeIndex === idx;
            const indent = Math.min(2, Math.max(0, opt.level ?? 0));
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onClick={() => onChange(opt.value)}
                className={cn(
                  "flex min-h-9 w-full min-w-0 items-center gap-2.5 overflow-hidden whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
                  indent > 0 && "min-h-8 py-1.5",
                  isSelected
                    ? "bg-accent font-medium text-foreground"
                    : "text-muted-foreground",
                  isActive && !isSelected && "bg-accent/60",
                  !isSelected && !isActive && "hover:bg-accent/40",
                  opt.disabled && "cursor-not-allowed opacity-40",
                )}
                onMouseEnter={() => {
                  onActiveIndexChange(idx);
                }}
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  {isSelected && (
                    <svg
                      className="h-4 w-4 text-primary"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  )}
                </span>
                {showIconColumn ? (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                    {opt.icon ? (
                      <Image
                        src={opt.icon}
                        alt=""
                        width={20}
                        height={20}
                        className="h-5 w-5 object-contain"
                        unoptimized
                      />
                    ) : null}
                  </span>
                ) : null}
                <span
                  className="flex min-w-0 flex-1 items-center gap-2"
                  style={{ paddingLeft: indent * 18 }}
                >
                  {indent > 0 ? (
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-bl-[4px] border-b border-l border-border/80"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className={cn(
                      "truncate whitespace-nowrap",
                      indent > 0
                        ? isSelected
                          ? "text-[13px] text-foreground"
                          : "text-[13px] text-muted-foreground"
                        : "font-medium text-foreground",
                    )}
                  >
                    {opt.label}
                  </span>
                </span>
                {opt.suffix && (
                  <span
                    className="max-w-[120px] shrink-0 truncate whitespace-nowrap text-[10px] text-muted-foreground/70"
                    title={opt.suffix}
                  >
                    {opt.suffix}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>,
    container ?? document.body,
  );
}
