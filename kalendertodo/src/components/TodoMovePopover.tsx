import React, {useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  GripHorizontal,
  X,
} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import type {EventOccurrence, TodoItem} from '../types/planner';
import {
  addDays,
  formatDayNumber,
  formatWeekdayShort,
  minutesToTimeStr,
  parseLocalDate,
  toLocalDateStr,
} from '../utils/date';

const MONTH_NAMES_FULL = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

const WEEKDAY_HEADERS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

interface TodoMovePopoverProps {
  todo: TodoItem;
  defaultDate: string;
  getOccurrencesForDate: (dateStr: string) => EventOccurrence[];
  onSelectTarget: (
    targetEventId: string | null,
    targetSubEventId: string | null,
    targetDateStr: string
  ) => Promise<void> | void;
  onClose: () => void;
  popoverDataAttr: 'week' | 'day' | 'list';
}

function getNextMondayStr(baseDateStr: string): string {
  const d = parseLocalDate(baseDateStr);
  const dow = d.getDay(); // 0=Sun, 1=Mon, ...
  const daysToAdd = dow === 1 ? 7 : (8 - dow) % 7 || 7;
  return addDays(baseDateStr, daysToAdd);
}

function formatShortGermanDate(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  const wd = formatWeekdayShort(dateStr);
  const day = formatDayNumber(dateStr);
  const month = new Intl.DateTimeFormat('de-DE', {month: '2-digit'}).format(d);
  return `${wd}, ${day}.${month}.`;
}

function formatFullShortGermanDate(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  const wd = formatWeekdayShort(dateStr);
  const day = formatDayNumber(dateStr);
  const month = new Intl.DateTimeFormat('de-DE', {month: 'short'}).format(d);
  return `${wd}, ${day}. ${month}`;
}

export const TodoMovePopover: React.FC<TodoMovePopoverProps> = ({
  todo,
  defaultDate,
  getOccurrencesForDate,
  onSelectTarget,
  onClose,
  popoverDataAttr,
}) => {
  const todayStr = toLocalDateStr(new Date());
  const tomorrowStr = addDays(todayStr, 1);
  const nextMondayStr = getNextMondayStr(todayStr);

  const initialCalDate = parseLocalDate(defaultDate || todayStr);
  const [chosenDate, setChosenDate] = useState<string | null>(null);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [calYear, setCalYear] = useState(initialCalDate.getFullYear());
  const [calMonth, setCalMonth] = useState(initialCalDate.getMonth());
  const [saving, setSaving] = useState(false);

  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(todo.id);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(calYear, calMonth, 1, 0, 0, 0, 0);
    const dayOfWeek = firstOfMonth.getDay(); // 0=Sun..6=Sat
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const gridStart = new Date(calYear, calMonth, 1 + mondayOffset, 0, 0, 0, 0);
    return Array.from({length: 42}, (_, idx) => {
      const d = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + idx,
        0,
        0,
        0,
        0
      );
      return {
        dateStr: toLocalDateStr(d),
        dayNum: d.getDate(),
        inCurrentMonth: d.getMonth() === calMonth,
      };
    });
  }, [calYear, calMonth]);

  const shiftCalMonth = (delta: number) => {
    const next = new Date(calYear, calMonth + delta, 1, 0, 0, 0, 0);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
  };

  const targetOccurrences = useMemo(() => {
    if (!chosenDate) return [];
    return [...getOccurrencesForDate(chosenDate)].sort(
      (a, b) => a.startMinutes - b.startMinutes
    );
  }, [chosenDate, getOccurrencesForDate]);

  const portalDataAttrs = {
    'data-week-popover': popoverDataAttr === 'week' ? 'true' : undefined,
    'data-day-popover': popoverDataAttr === 'day' ? 'true' : undefined,
    'data-list-popover': popoverDataAttr === 'list' ? 'true' : undefined,
  };

  const handleAssign = async (
    targetEventId: string | null,
    targetSubEventId: string | null,
    targetDateStr: string
  ) => {
    if (saving) return;
    setSaving(true);
    try {
      await onSelectTarget(targetEventId, targetSubEventId, targetDateStr);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      {...portalDataAttrs}
      data-no-drag="true"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
    >
      <div
        {...portalDataAttrs}
        data-no-drag="true"
        style={dragStyle}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[300px] rounded-2xl border border-slate-200 bg-white p-3 text-xs text-slate-900 shadow-2xl"
      >
        {chosenDate === null ? (
          <>
            <div
              onPointerDown={onDragHandlePointerDown}
              className="mb-2 flex cursor-grab touch-none items-center justify-between gap-2 border-b border-slate-100 pb-2 select-none active:cursor-grabbing"
            >
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>Wohin verschieben?</span>
                </span>
                <p className="mt-0.5 truncate pl-5 text-[11px] text-slate-500">
                  {todo.title}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Schließen"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setChosenDate(todayStr)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100"
              >
                <span className="flex items-center gap-2">
                  <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                  <span>Heute</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>{formatShortGermanDate(todayStr)}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setChosenDate(tomorrowStr)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100"
              >
                <span className="flex items-center gap-2">
                  <CalendarDays className="h-3.5 w-3.5 text-slate-500" />
                  <span>Morgen</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>{formatShortGermanDate(tomorrowStr)}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setChosenDate(nextMondayStr)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100"
              >
                <span className="flex items-center gap-2">
                  <CalendarDays className="h-3.5 w-3.5 text-slate-500" />
                  <span>Nächsten Montag</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>{formatShortGermanDate(nextMondayStr)}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <div className="border-t border-slate-100 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCustomPicker((v) => !v)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <span className="flex items-center gap-2">
                    <Calendar className="h-3.5 w-3.5 text-slate-500" />
                    <span>Datum wählen...</span>
                  </span>
                  <ChevronRight
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                      showCustomPicker ? 'rotate-90' : ''
                    }`}
                  />
                </button>

                {showCustomPicker && (
                  <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="mb-2 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => shiftCalMonth(-1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                        aria-label="Vorheriger Monat"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="text-xs font-bold text-slate-800">
                        {MONTH_NAMES_FULL[calMonth]} {calYear}
                      </span>
                      <button
                        type="button"
                        onClick={() => shiftCalMonth(1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                        aria-label="Nächster Monat"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold uppercase text-slate-400">
                      {WEEKDAY_HEADERS.map((wd) => (
                        <div key={wd} className="py-0.5">
                          {wd}
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-0.5 text-center">
                      {calendarCells.map((cell) => {
                        const isToday = cell.dateStr === todayStr;
                        const isDefault = cell.dateStr === defaultDate;
                        return (
                          <button
                            key={cell.dateStr}
                            type="button"
                            onClick={() => setChosenDate(cell.dateStr)}
                            className={`font-mono-tabular mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-xs transition-colors ${
                              isDefault
                                ? 'bg-slate-900 font-bold text-white'
                                : cell.inCurrentMonth
                                  ? 'text-slate-800 hover:bg-blue-100 hover:text-blue-700'
                                  : 'text-slate-400 hover:bg-slate-200/60'
                            } ${
                              isToday && !isDefault
                                ? 'ring-1 ring-inset ring-blue-500 font-bold'
                                : ''
                            }`}
                          >
                            {cell.dayNum}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <div
              onPointerDown={onDragHandlePointerDown}
              className="mb-2 flex cursor-grab touch-none items-center justify-between gap-1 border-b border-slate-100 pb-2 select-none active:cursor-grabbing"
            >
              <button
                type="button"
                onClick={() => setChosenDate(null)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Zurück</span>
              </button>
              <span className="truncate text-xs font-semibold text-slate-800">
                {formatFullShortGermanDate(chosenDate)}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Schließen"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

          <div className="max-h-52 space-y-0.5 overflow-y-auto">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleAssign(null, null, chosenDate)}
              className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors hover:bg-slate-100 disabled:opacity-50 ${
                todo.event_id === null && todo.due_date === chosenDate
                  ? 'font-semibold text-blue-600'
                  : 'font-medium text-slate-700'
              }`}
            >
              <span>Loses Tages-To-Do ({formatShortGermanDate(chosenDate)})</span>
              {todo.event_id === null && todo.due_date === chosenDate && (
                <Check className="h-3 w-3 shrink-0" />
              )}
            </button>

            <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Termine an diesem Tag
            </div>

            {targetOccurrences.length === 0 ? (
              <div className="px-2 py-1.5 text-[11px] text-slate-400">
                Keine Termine an diesem Tag.
              </div>
            ) : (
              targetOccurrences.map((occ) => {
                const isCurrentEvent =
                  todo.event_id === occ.event.id && todo.sub_event_id === null;
                return (
                  <div key={occ.occurrenceKey} className="space-y-0.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleAssign(occ.event.id, null, chosenDate)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] transition-colors hover:bg-slate-100 disabled:opacity-50 ${
                        isCurrentEvent
                          ? 'font-semibold text-blue-600'
                          : 'font-medium text-slate-800'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{backgroundColor: occ.colorHex}}
                        />
                        <span className="font-mono-tabular shrink-0 text-[10px] text-slate-400">
                          {minutesToTimeStr(occ.startMinutes)}
                        </span>
                        <span className={`truncate ${occ.isCancelled ? 'line-through opacity-65' : ''}`}>
                          {occ.title}
                        </span>
                      </span>
                      {isCurrentEvent && <Check className="h-3 w-3 shrink-0" />}
                    </button>

                    {occ.subEvents.map((se) => {
                      const isCurrentSub =
                        todo.event_id === occ.event.id && todo.sub_event_id === se.id;
                      return (
                        <button
                          key={se.id}
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handleAssign(occ.event.id, se.id, chosenDate)
                          }
                          className={`flex w-full items-center justify-between gap-2 rounded-lg py-0.5 pl-6 pr-2 text-left text-[11px] transition-colors hover:bg-slate-100 disabled:opacity-50 ${
                            isCurrentSub
                              ? 'font-semibold text-blue-600'
                              : 'text-slate-600'
                          }`}
                        >
                          <span className="truncate">↳ {se.title}</span>
                          {isCurrentSub && <Check className="h-3 w-3 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
      </div>
    </div>,
    document.body
  );
};
