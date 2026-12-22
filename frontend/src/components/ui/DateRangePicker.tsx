"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  format,
  parse,
  isValid,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  addMonths,
  subMonths,
  subDays,
  isSameMonth,
  isSameDay,
  isBefore,
  isAfter,
  setMonth,
  setYear,
} from "date-fns";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";

export interface DateRangeValue {
  fromDate: string; // "YYYY-MM-DD" or ""
  toDate: string;   // "YYYY-MM-DD" or ""
}

interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  minDate?: string | null;
  className?: string;
}

type PresetKey = "ALL" | "TODAY" | "YESTERDAY" | "7D" | "30D" | "THIS_MONTH" | "LAST_MONTH";

interface PresetDef {
  key: PresetKey;
  label: string;
  getRange: (today: Date) => DateRangeValue;
}

const IST_TIMEZONE = "Asia/Kolkata";
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function getIstTodayString(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseYmd(value: string): Date | null {
  if (!value) return null;
  const parsed = parse(value, "yyyy-MM-dd", new Date());
  return isValid(parsed) ? parsed : null;
}

function toYmd(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function formatReadable(value: string): string {
  const d = parseYmd(value);
  return d ? format(d, "dd MMM yyyy") : value;
}

function formatCompact(value: string): string {
  const d = parseYmd(value);
  return d ? format(d, "dd MMM") : value;
}

function buildMonthGrid(monthDate: Date): Date[] {
  const monthStart = startOfMonth(monthDate);
  const monthEnd = endOfMonth(monthDate);
  return eachDayOfInterval({
    start: startOfWeek(monthStart, { weekStartsOn: 0 }),
    end: endOfWeek(monthEnd, { weekStartsOn: 0 }),
  });
}

const PRESETS: PresetDef[] = [
  {
    key: "ALL",
    label: "All Time",
    getRange: () => ({ fromDate: "", toDate: "" }),
  },
  {
    key: "TODAY",
    label: "Today",
    getRange: (today) => {
      const s = toYmd(today);
      return { fromDate: s, toDate: s };
    },
  },
  {
    key: "YESTERDAY",
    label: "Yesterday",
    getRange: (today) => {
      const s = toYmd(subDays(today, 1));
      return { fromDate: s, toDate: s };
    },
  },
  {
    key: "7D",
    label: "Last 7 Days",
    getRange: (today) => ({
      fromDate: toYmd(subDays(today, 6)),
      toDate: toYmd(today),
    }),
  },
  {
    key: "30D",
    label: "Last 30 Days",
    getRange: (today) => ({
      fromDate: toYmd(subDays(today, 29)),
      toDate: toYmd(today),
    }),
  },
  {
    key: "THIS_MONTH",
    label: "This Month",
    getRange: (today) => ({
      fromDate: toYmd(startOfMonth(today)),
      toDate: toYmd(today),
    }),
  },
  {
    key: "LAST_MONTH",
    label: "Last Month",
    getRange: (today) => {
      const prev = subMonths(today, 1);
      return {
        fromDate: toYmd(startOfMonth(prev)),
        toDate: toYmd(endOfMonth(prev)),
      };
    },
  },
];

export function DateRangePicker({ value, onChange, minDate, className = "" }: DateRangePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState<string>(value.fromDate);
  const [draftTo, setDraftTo] = useState<string>(value.toDate);
  const [selectingField, setSelectingField] = useState<"from" | "to">("from");
  const [hoverDate, setHoverDate] = useState<Date | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const todayDate = useMemo(() => {
    const parsed = parseYmd(getIstTodayString());
    return parsed || new Date();
  }, []);

  const currentYear = todayDate.getFullYear();
  const minYear = useMemo(() => {
    if (!minDate) return currentYear;
    const parsed = new Date(minDate);
    if (Number.isNaN(parsed.getTime())) return currentYear;
    return Math.min(parsed.getFullYear(), currentYear);
  }, [minDate, currentYear]);

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear; y >= minYear; y--) {
      years.push(y);
    }
    return years;
  }, [currentYear, minYear]);

  // Right calendar shows `viewMonth`; left calendar shows `subMonths(viewMonth, 1)` on desktop
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const initial = parseYmd(value.toDate) || parseYmd(value.fromDate) || todayDate;
    return startOfMonth(initial);
  });

  useEffect(() => {
    if (isOpen) {
      setDraftFrom(value.fromDate);
      setDraftTo(value.toDate);
      setSelectingField(value.fromDate && !value.toDate ? "to" : "from");
      setHoverDate(null);
      const anchor = parseYmd(value.toDate) || parseYmd(value.fromDate) || todayDate;
      setViewMonth(startOfMonth(anchor));
    }
  }, [isOpen, value.fromDate, value.toDate, todayDate]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const activePreset = useMemo(() => {
    return PRESETS.find((p) => {
      const r = p.getRange(todayDate);
      return r.fromDate === value.fromDate && r.toDate === value.toDate;
    });
  }, [value.fromDate, value.toDate, todayDate]);

  const triggerLabel = useMemo(() => {
    if (activePreset) return activePreset.label;
    if (value.fromDate && value.toDate) {
      if (value.fromDate === value.toDate) return formatReadable(value.fromDate);
      const from = parseYmd(value.fromDate);
      const to = parseYmd(value.toDate);
      if (from && to && from.getFullYear() === to.getFullYear()) {
        return `${formatCompact(value.fromDate)} – ${formatReadable(value.toDate)}`;
      }
      return `${formatReadable(value.fromDate)} – ${formatReadable(value.toDate)}`;
    }
    if (value.fromDate) return `From ${formatReadable(value.fromDate)}`;
    if (value.toDate) return `Until ${formatReadable(value.toDate)}`;
    return "All Time";
  }, [activePreset, value.fromDate, value.toDate]);

  const leftMonth = useMemo(() => startOfMonth(subMonths(viewMonth, 1)), [viewMonth]);
  const rightMonth = useMemo(() => startOfMonth(viewMonth), [viewMonth]);

  const leftDays = useMemo(() => buildMonthGrid(leftMonth), [leftMonth]);
  const rightDays = useMemo(() => buildMonthGrid(rightMonth), [rightMonth]);

  const draftFromDate = parseYmd(draftFrom);
  const draftToDate = parseYmd(draftTo);

  const handleDayClick = (day: Date) => {
    const clicked = toYmd(day);
    if (selectingField === "from") {
      setDraftFrom(clicked);
      // If existing end date is before new start date, reset end date so user picks cleanly
      if (draftToDate && isAfter(day, draftToDate)) {
        setDraftTo("");
      }
      setSelectingField("to");
      setHoverDate(null);
      return;
    }

    // Selecting "to"
    if (draftFromDate && isBefore(day, draftFromDate)) {
      // Auto-swap so clicking an earlier date still produces a valid range
      setDraftFrom(clicked);
      setDraftTo(draftFrom);
    } else {
      setDraftTo(clicked);
    }
    setSelectingField("from");
    setHoverDate(null);
  };

  const handlePresetClick = (preset: PresetDef) => {
    const range = preset.getRange(todayDate);
    onChange(range);
    setIsOpen(false);
  };

  const handleApply = () => {
    if (draftFrom && !draftTo) {
      onChange({ fromDate: draftFrom, toDate: draftFrom });
    } else if (!draftFrom && draftTo) {
      onChange({ fromDate: draftTo, toDate: draftTo });
    } else {
      onChange({ fromDate: draftFrom, toDate: draftTo });
    }
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange({ fromDate: "", toDate: "" });
    setIsOpen(false);
  };

  const hasFilter = Boolean(value.fromDate || value.toDate);

  const previewStart = useMemo(() => {
    if (!draftFromDate) return null;
    if (selectingField === "to" && hoverDate) {
      return isBefore(hoverDate, draftFromDate) ? hoverDate : draftFromDate;
    }
    return draftFromDate;
  }, [draftFromDate, selectingField, hoverDate]);

  const previewEnd = useMemo(() => {
    if (selectingField === "to" && hoverDate && draftFromDate) {
      return isAfter(hoverDate, draftFromDate) ? hoverDate : draftFromDate;
    }
    if (draftToDate) return draftToDate;
    return draftFromDate;
  }, [draftFromDate, draftToDate, selectingField, hoverDate]);

  const renderMonthGrid = (monthDate: Date, days: Date[]) => (
    <div className="w-[244px]">
      <div className="text-center text-xs font-bold text-zinc-800 mb-2">
        {format(monthDate, "MMMM yyyy")}
      </div>
      <div className="grid grid-cols-7 mb-1">
        {WEEKDAYS.map((wd) => (
          <div
            key={wd}
            className="h-6 flex items-center justify-center text-[10px] font-bold uppercase tracking-wider text-zinc-400"
          >
            {wd}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5" onMouseLeave={() => setHoverDate(null)}>
        {days.map((day) => {
          const inCurrentMonth = isSameMonth(day, monthDate);
          const isToday = isSameDay(day, todayDate);
          const isStart = Boolean(draftFromDate && isSameDay(day, draftFromDate));
          const isEnd = Boolean(draftToDate && isSameDay(day, draftToDate));
          const isSelectedEdge = inCurrentMonth && (isStart || isEnd);
          const isInRange =
            inCurrentMonth &&
            Boolean(previewStart && previewEnd) &&
            !isSameDay(previewStart!, previewEnd!) &&
            isAfter(day, previewStart!) &&
            isBefore(day, previewEnd!);
          const isPreviewStart =
            inCurrentMonth &&
            Boolean(previewStart && previewEnd && !isSameDay(previewStart, previewEnd) && isSameDay(day, previewStart));
          const isPreviewEnd =
            inCurrentMonth &&
            Boolean(previewStart && previewEnd && !isSameDay(previewStart, previewEnd) && isSameDay(day, previewEnd));

          return (
            <div
              key={`${format(monthDate, "yyyy-MM")}-${day.toISOString()}`}
              className={`h-8 flex items-center justify-center ${
                isInRange
                  ? "bg-purple-50"
                  : isPreviewStart
                  ? "bg-gradient-to-r from-transparent to-purple-50"
                  : isPreviewEnd
                  ? "bg-gradient-to-l from-transparent to-purple-50"
                  : ""
              }`}
            >
              <button
                type="button"
                onClick={() => handleDayClick(day)}
                onMouseEnter={() => {
                  if (selectingField === "to" && draftFromDate) {
                    setHoverDate(day);
                  }
                }}
                aria-label={format(day, "dd MMMM yyyy")}
                className={`w-8 h-8 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                  isSelectedEdge
                    ? "bg-[#6326E8] text-white shadow-sm"
                    : isInRange
                    ? "text-[#4C1D95] hover:bg-purple-100"
                    : inCurrentMonth
                    ? isToday
                      ? "text-[#6326E8] ring-1 ring-[#6326E8]/40 bg-purple-50/40 hover:bg-purple-100"
                      : "text-zinc-800 hover:bg-zinc-100"
                    : "text-zinc-300 hover:bg-zinc-50 hover:text-zinc-500"
                }`}
              >
                {format(day, "d")}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Single Clean Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label="Filter by date range"
        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border shadow-sm transition-colors ${
          hasFilter
            ? "bg-white text-zinc-900 border-white/90 hover:bg-zinc-50"
            : "bg-white/10 text-white border-white/20 hover:bg-white/20"
        }`}
      >
        <Calendar className={`w-3.5 h-3.5 shrink-0 ${hasFilter ? "text-[#6326E8]" : "text-slate-300"}`} />
        <span className="whitespace-nowrap">{triggerLabel}</span>
        {hasFilter ? (
          <span
            role="button"
            tabIndex={0}
            onClick={handleClear}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                handleClear(e as unknown as React.MouseEvent);
              }
            }}
            aria-label="Clear date filter"
            title="Reset to All Time"
            className="ml-0.5 p-0.5 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors"
          >
            <X className="w-3 h-3" />
          </span>
        ) : (
          <ChevronDown className={`w-3.5 h-3.5 text-slate-300 transition-transform ${isOpen ? "rotate-180" : ""}`} />
        )}
      </button>

      {/* Dual-Month Popover Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Select date range"
          className="absolute right-0 mt-2 z-50 w-[290px] sm:w-auto rounded-2xl bg-white border border-zinc-200 shadow-[0_24px_60px_-14px_rgba(15,23,42,0.32)] overflow-hidden"
        >
          <div className="flex flex-col sm:flex-row">
            {/* Quick Shortcuts Sidebar */}
            <div className="sm:w-36 border-b sm:border-b-0 sm:border-r border-zinc-100 bg-zinc-50/80 p-2.5 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-visible shrink-0">
              <div className="hidden sm:block px-2.5 pb-1.5 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Quick Select
              </div>
              {PRESETS.map((preset) => {
                const isSelected = activePreset?.key === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => handlePresetClick(preset)}
                    className={`px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold whitespace-nowrap transition-colors ${
                      isSelected
                        ? "bg-[#6326E8] text-white shadow-sm"
                        : "text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-950"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Right Area: Guided Start/End Boxes + Jump Controls + Dual Calendar */}
            <div className="p-3.5 flex flex-col">
              {/* Guided From -> To Selection Indicators */}
              <div className="flex items-center gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => setSelectingField("from")}
                  className={`flex-1 px-2.5 py-1.5 rounded-xl border text-left transition-colors ${
                    selectingField === "from"
                      ? "border-[#6326E8] bg-purple-50/60 ring-2 ring-[#6326E8]/15"
                      : "border-zinc-200 bg-zinc-50 hover:border-zinc-300"
                  }`}
                >
                  <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                    Start Date
                  </div>
                  <div className="text-xs font-bold text-zinc-900 tabular-nums">
                    {draftFrom ? formatReadable(draftFrom) : "Select date"}
                  </div>
                </button>
                <span className="text-zinc-300 text-xs font-bold shrink-0">→</span>
                <button
                  type="button"
                  onClick={() => setSelectingField("to")}
                  className={`flex-1 px-2.5 py-1.5 rounded-xl border text-left transition-colors ${
                    selectingField === "to"
                      ? "border-[#6326E8] bg-purple-50/60 ring-2 ring-[#6326E8]/15"
                      : "border-zinc-200 bg-zinc-50 hover:border-zinc-300"
                  }`}
                >
                  <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                    End Date
                  </div>
                  <div className="text-xs font-bold text-zinc-900 tabular-nums">
                    {draftTo ? formatReadable(draftTo) : "Select date"}
                  </div>
                </button>
              </div>

              {/* Month / Year Quick Jump Bar */}
              <div className="flex items-center justify-between gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => setViewMonth((m) => subMonths(m, 1))}
                  aria-label="Previous month"
                  className="p-1.5 rounded-lg border border-zinc-200 text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Jump to month"
                    value={viewMonth.getMonth()}
                    onChange={(e) => setViewMonth((m) => setMonth(m, Number(e.target.value)))}
                    className="px-2 py-1 rounded-lg border border-zinc-200 bg-white text-xs font-semibold text-zinc-800 focus:outline-none focus:border-[#6326E8]"
                  >
                    {MONTHS.map((name, idx) => (
                      <option key={name} value={idx}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Jump to year"
                    value={viewMonth.getFullYear()}
                    onChange={(e) => setViewMonth((m) => setYear(m, Number(e.target.value)))}
                    className="px-2 py-1 rounded-lg border border-zinc-200 bg-white text-xs font-semibold text-zinc-800 focus:outline-none focus:border-[#6326E8]"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setViewMonth((m) => addMonths(m, 1))}
                  aria-label="Next month"
                  className="p-1.5 rounded-lg border border-zinc-200 text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 transition-colors"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Dual Side-by-Side Calendars on Desktop, Single on Mobile */}
              <div className="flex gap-4 justify-center">
                <div className="hidden md:block">
                  {renderMonthGrid(leftMonth, leftDays)}
                </div>
                <div className="hidden md:block w-px bg-zinc-100" />
                <div>
                  {renderMonthGrid(rightMonth, rightDays)}
                </div>
              </div>

              {/* Footer */}
              <div className="mt-3 pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-500">
                  {selectingField === "from"
                    ? "Click a date to set Start Date"
                    : "Now click a date to set End Date"}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftFrom("");
                      setDraftTo("");
                      setSelectingField("from");
                      onChange({ fromDate: "", toDate: "" });
                      setIsOpen(false);
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-zinc-600 hover:bg-zinc-100 transition-colors"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={handleApply}
                    className="px-3.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#6326E8] hover:bg-[#521DC7] text-white shadow-sm transition-colors"
                  >
                    Apply
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
