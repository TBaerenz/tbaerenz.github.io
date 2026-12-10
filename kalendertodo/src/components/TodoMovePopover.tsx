import React, {useMemo, useState} from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarDays,
  Check,
  ChevronRight,
  X,
} from 'lucide-react';
import type {EventOccurrence, TodoItem} from '../types/planner';
import {
  addDays,
  formatDayNumber,
  formatWeekdayShort,
  minutesToTimeStr,
  parseLocalDate,
  toLocalDateStr,
} from '../utils/date';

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

  const [chosenDate, setChosenDate] = useState<string | null>(null);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [customDate, setCustomDate] = useState<string>(defaultDate || todayStr);
  const [saving, setSaving] = useState(false);

  const targetOccurrences = useMemo(() => {
    if (!chosenDate) return [];
    return [...getOccurrencesForDate(chosenDate)].sort(
      (a, b) => a.startMinutes - b.startMinutes
    );
  }, [chosenDate, getOccurrencesForDate]);

  const dataAttrs =
    popoverDataAttr === 'week'
      ? {'data-week-popover': 'true'}
      : popoverDataAttr === 'day'
      ? {'data-day-popover': 'true'}
      : {'data-list-popover': 'true'};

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

  return (
    <div
      {...dataAttrs}
      onClick={(e) => e.stopPropagation()}
      className="mt-2 w-full min-w-[230px] rounded-xl border border-slate-200 bg-white p-2 text-xs shadow-xl"
    >
      {chosenDate === null ? (
        <>
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold text-slate-600">
              Wohin verschieben?
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Schließen"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setChosenDate(todayStr)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100"
            >
              <span className="flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                <span>Heute</span>
              </span>
              <span className="flex items-center gap-1 text-[10px] text-slate-400">
                <span>{formatShortGermanDate(todayStr)}</span>
                <ChevronRight className="h-3 w-3" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setChosenDate(tomorrowStr)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100"
            >
              <span className="flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-slate-500" />
                <span>Morgen</span>
              </span>
              <span className="flex items-center gap-1 text-[10px] text-slate-400">
                <span>{formatShortGermanDate(tomorrowStr)}</span>
                <ChevronRight className="h-3 w-3" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setChosenDate(nextMondayStr)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100"
            >
              <span className="flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-slate-500" />
                <span>Nächsten Montag</span>
              </span>
              <span className="flex items-center gap-1 text-[10px] text-slate-400">
                <span>{formatShortGermanDate(nextMondayStr)}</span>
                <ChevronRight className="h-3 w-3" />
              </span>
            </button>

            <div className="border-t border-slate-100 pt-1">
              {!showCustomPicker ? (
                <button
                  type="button"
                  onClick={() => setShowCustomPicker(true)}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <span className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-slate-500" />
                    <span>Datum wählen...</span>
                  </span>
                  <ChevronRight className="h-3 w-3 text-slate-400" />
                </button>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (/^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
                      setChosenDate(customDate);
                    }
                  }}
                  className="flex items-center gap-1.5 px-1 pt-0.5"
                >
                  <input
                    type="date"
                    value={customDate}
                    onChange={(e) => setCustomDate(e.target.value)}
                    autoFocus
                    className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={!/^\d{4}-\d{2}-\d{2}$/.test(customDate)}
                    className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    Weiter
                  </button>
                </form>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="mb-1.5 flex items-center justify-between gap-1 border-b border-slate-100 pb-1.5">
            <button
              type="button"
              onClick={() => setChosenDate(null)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Zurück</span>
            </button>
            <span className="truncate text-[11px] font-semibold text-slate-800">
              {formatFullShortGermanDate(chosenDate)}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Schließen"
            >
              <X className="h-3.5 w-3.5" />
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
  );
};
