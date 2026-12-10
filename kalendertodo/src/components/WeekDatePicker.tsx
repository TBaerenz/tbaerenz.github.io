import React, {useMemo, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  GripHorizontal,
} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import {parseLocalDate, toLocalDateStr} from '../utils/date';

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

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
];

const WEEKDAY_HEADERS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

interface WeekDatePickerProps {
  selectedDate: string;
  displayedDates: string[];
  todayStr: string;
  onSelectDate: (dateStr: string) => void;
  onClose: () => void;
}

export const WeekDatePicker: React.FC<WeekDatePickerProps> = ({
  selectedDate,
  displayedDates,
  todayStr,
  onSelectDate,
  onClose,
}) => {
  const initialDate = parseLocalDate(selectedDate);
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [mode, setMode] = useState<'days' | 'months' | 'years'>('days');
  const [yearRangeStart, setYearRangeStart] = useState(
    Math.floor(initialDate.getFullYear() / 12) * 12
  );
  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(true);

  const displayedSet = useMemo(() => new Set(displayedDates), [displayedDates]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1, 0, 0, 0, 0);
    const dayOfWeek = firstOfMonth.getDay(); // 0=Sun..6=Sat
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const gridStart = new Date(viewYear, viewMonth, 1 + mondayOffset, 0, 0, 0, 0);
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
        inCurrentMonth: d.getMonth() === viewMonth,
      };
    });
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1, 0, 0, 0, 0);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const shiftYear = (delta: number) => {
    setViewYear((y) => y + delta);
  };

  return (
    <div
      data-week-popover="true"
      style={dragStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="absolute left-0 top-full z-[110] mt-1.5 w-72 rounded-2xl border border-slate-200 bg-white p-3 text-slate-900 shadow-2xl sm:w-80"
    >
      {mode === 'days' && (
        <>
          {/* Header with 1-click Year & Month jumps + Month/Year grid triggers */}
          <div
            onPointerDown={onDragHandlePointerDown}
            className="mb-2.5 flex cursor-grab touch-none items-center justify-between gap-1 select-none active:cursor-grabbing"
          >
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => shiftYear(-1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                title="Ein Jahr zurück"
                aria-label="Ein Jahr zurück"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                title="Einen Monat zurück"
                aria-label="Einen Monat zurück"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMode('months')}
                className="rounded-lg px-2 py-1 text-xs font-bold text-slate-900 hover:bg-slate-100"
                title="Monat direkt auswählen"
              >
                {MONTH_NAMES_FULL[viewMonth]}
              </button>
              <button
                type="button"
                onClick={() => {
                  setYearRangeStart(Math.floor(viewYear / 12) * 12);
                  setMode('years');
                }}
                className="font-mono-tabular rounded-lg px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                title="Jahr direkt auswählen"
              >
                {viewYear}
              </button>
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                title="Einen Monat vor"
                aria-label="Einen Monat vor"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftYear(1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                title="Ein Jahr vor"
                aria-label="Ein Jahr vor"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {WEEKDAY_HEADERS.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-y-0.5 text-center">
            {calendarCells.map((cell) => {
              const isSelected = cell.dateStr === selectedDate;
              const isInDisplayedWeek = displayedSet.has(cell.dateStr);
              const isToday = cell.dateStr === todayStr;

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => {
                    onSelectDate(cell.dateStr);
                    onClose();
                  }}
                  className={`font-mono-tabular relative mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-xs transition-colors ${
                    isSelected
                      ? 'bg-slate-900 font-bold text-white shadow-xs'
                      : isInDisplayedWeek
                        ? 'bg-blue-50 font-semibold text-blue-700 hover:bg-blue-100'
                        : cell.inCurrentMonth
                          ? 'text-slate-800 hover:bg-slate-100'
                          : 'text-slate-400 hover:bg-slate-100'
                  } ${
                    isToday && !isSelected
                      ? 'ring-1 ring-inset ring-blue-500 font-bold'
                      : ''
                  }`}
                >
                  {cell.dayNum}
                </button>
              );
            })}
          </div>

          {/* Footer Quick Shortcuts */}
          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px]">
            <button
              type="button"
              onClick={() => {
                onSelectDate(todayStr);
                onClose();
              }}
              className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-200"
            >
              Heute
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-3)}
                className="rounded-md px-1.5 py-1 font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                title="3 Monate zurück"
              >
                -3M
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(3)}
                className="rounded-md px-1.5 py-1 font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                title="3 Monate vor"
              >
                +3M
              </button>
              <button
                type="button"
                onClick={() => shiftYear(1)}
                className="rounded-md px-1.5 py-1 font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                title="1 Jahr vor"
              >
                +1J
              </button>
            </div>
          </div>
        </>
      )}

      {mode === 'months' && (
        <>
          <div
            onPointerDown={onDragHandlePointerDown}
            className="mb-3 flex cursor-grab touch-none items-center justify-between select-none active:cursor-grabbing"
          >
            <button
              type="button"
              onClick={() => shiftYear(-1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Vorheriges Jahr"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setYearRangeStart(Math.floor(viewYear / 12) * 12);
                setMode('years');
              }}
              className="font-mono-tabular rounded-lg px-3 py-1 text-sm font-bold text-slate-900 hover:bg-slate-100"
              title="Jahr auswählen"
            >
              {viewYear}
            </button>
            <button
              type="button"
              onClick={() => shiftYear(1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Nächstes Jahr"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_NAMES_SHORT.map((label, mIdx) => {
              const isActive =
                mIdx === initialDate.getMonth() &&
                viewYear === initialDate.getFullYear();
              const isViewed = mIdx === viewMonth;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setViewMonth(mIdx);
                    setMode('days');
                  }}
                  className={`rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : isViewed
                        ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-300'
                        : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </>
      )}

      {mode === 'years' && (
        <>
          <div
            onPointerDown={onDragHandlePointerDown}
            className="mb-3 flex cursor-grab touch-none items-center justify-between select-none active:cursor-grabbing"
          >
            <button
              type="button"
              onClick={() => setYearRangeStart((y) => y - 12)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Vorherige Jahre"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-mono-tabular inline-flex items-center gap-1 text-xs font-bold text-slate-900">
              <GripHorizontal className="h-3 w-3 text-slate-400" />
              <span>
                {yearRangeStart} – {yearRangeStart + 11}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setYearRangeStart((y) => y + 12)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Nächste Jahre"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({length: 12}, (_, idx) => yearRangeStart + idx).map((yr) => {
              const isActive = yr === initialDate.getFullYear();
              const isViewed = yr === viewYear;
              return (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    setViewYear(yr);
                    setMode('months');
                  }}
                  className={`font-mono-tabular rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : isViewed
                        ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-300'
                        : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {yr}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
