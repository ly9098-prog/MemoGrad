"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { CalendarDays, ChevronDown } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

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
