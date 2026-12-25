"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { format, parseISO, startOfMonth } from "date-fns";
import { zhCN } from "date-fns/locale";
import { CalendarClock, CalendarDays, ChevronDown } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "@/lib/utils";
import styles from "./date-picker.module.css";

export type DateRangePreset = {
  label: string;
  from: string;
  to: string;
};

export function DateRangePicker({
  from,
  to,
  onChange,
  placeholder = "选择日期范围",
  className,
  dateLabel = "注册日期",
  presets = [],
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
  placeholder?: string;
  className?: string;
  dateLabel?: string;
  presets?: DateRangePreset[];
}) {
  const [open, setOpen] = useState(false);
  const selected: DateRange | undefined =
    from || to
      ? {
          from: from ? parseISO(from) : undefined,
          to: to ? parseISO(to) : undefined,
        }
      : undefined;
  const label =
    from && to
      ? from === to
        ? from
        : `${from} — ${to}`
      : from
        ? `${from} 起`
        : to
          ? `截至 ${to}`
          : placeholder;

  const commit = (range: DateRange | undefined) => {
    onChange({
      from: range?.from ? format(range.from, "yyyy-MM-dd") : "",
      to: range?.to ? format(range.to, "yyyy-MM-dd") : "",
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="md"
          disablePressMotion
          aria-label={from || to ? `${dateLabel}：${label}` : `选择${dateLabel}`}
          className={cn(
            "h-10 w-full justify-start gap-2 border-input bg-card px-3 text-left font-normal hover:border-primary/45 hover:bg-card sm:w-[250px]",
            !from && !to && "text-muted-foreground",
            className,
          )}
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate text-xs tabular-nums">{label}</span>
          <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto max-w-[calc(100vw-1rem)] p-0"
        align="start"
        side="bottom"
        sideOffset={8}
        collisionPadding={12}
      >
        {presets.length ? (
          <div className="grid grid-cols-3 gap-1 border-b border-border/70 p-2">
            {presets.map((preset) => (
              <Button
                key={preset.label}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={from === preset.from && to === preset.to}
                className={cn(
                  "h-8 justify-center px-2 text-xs",
                  from === preset.from &&
                    to === preset.to &&
                    "bg-accent text-accent-foreground",
                )}
                onClick={() => {
                  onChange({ from: preset.from, to: preset.to });
                  setOpen(false);
                }}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        ) : null}
        <Calendar
          mode="range"
          defaultMonth={selected?.to ?? selected?.from}
          selected={selected}
          onSelect={(range) => {
            commit(range);
            if (
              range?.from &&
              range?.to &&
              range.from.getTime() !== range.to.getTime()
            ) {
              setOpen(false);
            }
          }}
          numberOfMonths={1}
        />
        <div className="flex items-center justify-between border-t border-border/70 px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange({ from: "", to: "" });
              setOpen(false);
            }}
          >
            清除
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            完成
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export type DatePickerMode = "date" | "datetime";

type ParsedDatePickerValue = {
  date: Date;
  dateStr: string;
  hour: number;
  minute: number;
};

function padTwo(value: number) {
  return String(value).padStart(2, "0");
}

function parseDatePickerValue(
  value: string,
  mode: DatePickerMode,
): ParsedDatePickerValue | null {
  const trimmed = value.trim();
  if (mode === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
    const date = parseISO(trimmed);
    if (Number.isNaN(date.getTime())) return null;
    return { date, dateStr: trimmed, hour: 0, minute: 0 };
  }
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const dateStr = match[1];
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  if (hour > 23 || minute > 59) return null;
  const date = parseISO(dateStr);
  if (Number.isNaN(date.getTime())) return null;
  return { date, dateStr, hour, minute };
}

function formatFullLabel(value: ParsedDatePickerValue, mode: DatePickerMode) {
  const dateLabel = format(value.date, "yyyy年M月d日 EEE", { locale: zhCN });
  return mode === "datetime"
    ? `${dateLabel} ${padTwo(value.hour)}:${padTwo(value.minute)}`
    : dateLabel;
}

function formatTriggerLabel(value: ParsedDatePickerValue, mode: DatePickerMode) {
  const dateLabel = format(value.date, "yyyy/MM/dd EEE", { locale: zhCN });
  return mode === "datetime"
    ? `${dateLabel} ${padTwo(value.hour)}:${padTwo(value.minute)}`
    : dateLabel;
}

function TimeColumn({
  label,
  ariaLabel,
  count,
  value,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  count: number;
  value: number;
  onChange: (value: number) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const options = useMemo(
    () => Array.from({ length: count }, (_, index) => index),
    [count],
  );

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const centerSelected = () => {
      if (list.clientHeight <= 0) return;
      const selected = list.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!selected) return;
      const centeredTop =
        selected.offsetTop - (list.clientHeight - selected.offsetHeight) / 2;
      list.scrollTo({ top: Math.max(0, centeredTop), behavior: "auto" });
      if (list.contains(document.activeElement)) {
        selected.focus({ preventScroll: true });
      }
    };
    centerSelected();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(centerSelected);
    observer.observe(list);
    return () => observer.disconnect();
  }, [value]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, current: number) {
    let next: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      next = (current + 1) % count;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      next = (current - 1 + count) % count;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = count - 1;
    }
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  }

  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-center text-[11px] font-medium text-muted-foreground">
        {label}
      </p>
      <div
        ref={listRef}
        role="radiogroup"
        aria-label={ariaLabel}
        className={styles.timeList}
      >
        {options.map((option) => {
          const selected = option === value;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(option)}
              onKeyDown={(event) => handleKeyDown(event, option)}
              className={styles.timeOption}
            >
              {padTwo(option)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DatePicker({
  id,
  value,
  onChange,
  mode = "date",
  minDate,
  placeholder,
  disabled = false,
  describedBy,
  ariaLabel,
  timeZoneLabel,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  mode?: DatePickerMode;
  minDate?: string;
  placeholder?: string;
  disabled?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  timeZoneLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"date" | "time">("date");
  const parsedValue = useMemo(() => parseDatePickerValue(value, mode), [mode, value]);
  const minDateValue = useMemo(() => {
    if (!minDate) return undefined;
    const parsed = parseISO(minDate);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }, [minDate]);
  const fallbackDateStr =
    minDate && minDateValue ? minDate : format(new Date(), "yyyy-MM-dd");
  const selected = useMemo<ParsedDatePickerValue>(
    () =>
      parsedValue ?? {
        date: parseISO(fallbackDateStr),
        dateStr: fallbackDateStr,
        hour: 9,
        minute: 0,
      },
    [fallbackDateStr, parsedValue],
  );
  const displayPlaceholder =
    placeholder ?? (mode === "datetime" ? "选择日期和时间" : "选择日期");
  const fullLabel = formatFullLabel(selected, mode);
  const triggerLabel = formatTriggerLabel(selected, mode);
  const hasValue = parsedValue !== null;
  const triggerAccessibleLabel = ariaLabel
    ? `${ariaLabel}${hasValue ? `：${fullLabel}` : ""}`
    : `${mode === "datetime" ? "选择日期时间" : "选择日期"}${hasValue ? `：${fullLabel}` : ""}`;

  function update(next: { dateStr?: string; hour?: number; minute?: number }) {
    const dateStr = next.dateStr ?? selected.dateStr;
    if (mode === "date") {
      onChange(dateStr);
      return;
    }
    const hour = next.hour ?? selected.hour;
    const minute = next.minute ?? selected.minute;
    onChange(`${dateStr}T${padTwo(hour)}:${padTwo(minute)}`);
  }

  const TriggerIcon = mode === "datetime" ? CalendarClock : CalendarDays;
  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) setMobilePane("date");
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={triggerAccessibleLabel}
          aria-describedby={describedBy}
          aria-haspopup="dialog"
          className={cn(
            "flex h-11 w-full items-center gap-2.5 rounded-[10px] border border-border bg-card px-3.5 text-left text-[14px] font-medium text-foreground transition-[border-color,box-shadow] duration-200 ease-out hover:border-primary/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60",
            className,
          )}
        >
          <TriggerIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span
            className={cn(
              "min-w-0 flex-1 truncate tabular-nums",
              !hasValue && "text-muted-foreground",
            )}
          >
            {hasValue ? triggerLabel : displayPlaceholder}
          </span>
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out",
              open && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        collisionPadding={12}
        aria-label={ariaLabel ? `选择${ariaLabel}` : mode === "datetime" ? "选择日期时间" : "选择日期"}
        className={cn(
          "max-h-[min(620px,var(--radix-popover-content-available-height))] overflow-y-auto overscroll-contain",
          mode === "datetime"
            ? "w-[min(480px,calc(100vw-2rem))]"
            : "w-[min(320px,calc(100vw-2rem))]",
        )}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const container = event.currentTarget;
          if (!(container instanceof HTMLElement)) return;
          const selectedDay = container.querySelector<HTMLElement>(
            '[data-slot="calendar"] [data-selected-single="true"]',
          );
          (selectedDay ?? container).focus();
        }}
      >
        <div
          className={styles.content}
          data-mobile-pane={mode === "datetime" ? mobilePane : undefined}
        >
          {mode === "datetime" ? (
            <div className={styles.mobileTabs} role="group" aria-label="选择日期或时间">
              <button
                type="button"
                aria-pressed={mobilePane === "date"}
                onClick={() => setMobilePane("date")}
                className={styles.mobileTab}
              >
                日期
              </button>
              <button
                type="button"
                aria-pressed={mobilePane === "time"}
                onClick={() => setMobilePane("time")}
                className={styles.mobileTab}
              >
                时间
              </button>
            </div>
          ) : null}
          <div className={styles.body}>
            <div className={styles.calendarPane}>
              <Calendar
                mode="single"
                className="mx-auto"
                selected={selected.date}
                defaultMonth={selected.date}
                startMonth={minDateValue ? startOfMonth(minDateValue) : undefined}
                disabled={minDateValue ? { before: minDateValue } : undefined}
                onSelect={(date) => {
                  if (date) update({ dateStr: format(date, "yyyy-MM-dd") });
                }}
              />
            </div>
            {mode === "datetime" ? (
              <div className={styles.timePane}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-muted-foreground">发送时刻</span>
                  <span className="text-[11px] text-muted-foreground">24 小时制</span>
                </div>
                <div className={cn(styles.timeLists, "mt-2")}>
                  <TimeColumn
                    label="时"
                    ariaLabel="小时"
                    count={24}
                    value={selected.hour}
                    onChange={(hour) => update({ hour })}
                  />
                  <TimeColumn
                    label="分"
                    ariaLabel="分钟"
                    count={60}
                    value={selected.minute}
                    onChange={(minute) => update({ minute })}
                  />
                </div>
              </div>
            ) : null}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-card px-3 py-2.5">
            <p className="min-w-0 truncate text-[12px] text-muted-foreground">
              {timeZoneLabel ? `${timeZoneLabel} ` : ""}
              <span className="font-medium text-foreground">
                {hasValue ? fullLabel : displayPlaceholder}
              </span>
            </p>
            <Button type="button" size="sm" onClick={() => setOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
