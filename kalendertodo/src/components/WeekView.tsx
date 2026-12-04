import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  ListTodo,
  Plus,
  Repeat,
  Settings2,
  X,
} from 'lucide-react';
import type {
  AttachmentItem,
  CalendarEvent,
  EventOccurrence,
  TodoCompletion,
  TodoItem,
} from '../types/planner';
import {computeEventTheme} from '../utils/color';
import {
  addDays,
  clampMinutes,
  dateAndTimeToIso,
  formatDayNumber,
  formatWeekdayShort,
  formatWeekRangeLabel,
  getWeekDates,
  HOUR_HEIGHT_WEEK,
  MINUTES_IN_DAY,
  minutesToTimeStr,
  snapMinutes,
  toLocalDateStr,
} from '../utils/date';
import {getLooseTodosForDate, isTodoCompletedOnDate} from '../utils/recurrence';

interface WeekViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  occurrences: EventOccurrence[];
  allTodos: TodoItem[];
  completions: TodoCompletion[];
  onOpenDay: (dateStr: string, focusOccurrenceKey?: string) => void;
  onCreateEventAt: (dateStr: string, startTime: string, endTime: string) => void;
  onEditEvent: (occ: EventOccurrence, openRecurrence?: boolean) => void;
  onMoveOrResize: (
    event: CalendarEvent,
    originalDate: string,
    newStartIso: string,
    newEndIso: string
  ) => void;
  onToggleTodo: (todoId: string, dateStr: string) => void;
  onQuickAddLooseTodo: (title: string, dateStr: string) => Promise<void>;
  onOpenAttachment: (att: AttachmentItem) => void;
}

interface PopoutTabState {
  occurrenceKey: string;
  itemType: 'todo' | 'attachment';
  itemId: string;
}

type DragInteraction =
  | {
      mode: 'create';
      dayIndex: number;
      startMinutes: number;
      currentMinutes: number;
    }
  | {
      mode: 'move';
      occ: EventOccurrence;
      startClientX: number;
      startClientY: number;
      originDayIndex: number;
      durationMinutes: number;
      offsetMinutes: number;
      currentDayIndex: number;
      currentStartMinutes: number;
      hasMoved: boolean;
    }
  | {
      mode: 'resize';
      occ: EventOccurrence;
      currentEndMinutes: number;
      hasResized: boolean;
    };

export const WeekView: React.FC<WeekViewProps> = ({
  selectedDate,
  onSelectDate,
  occurrences,
  allTodos,
  completions,
  onOpenDay,
  onCreateEventAt,
  onEditEvent,
  onMoveOrResize,
  onToggleTodo,
  onQuickAddLooseTodo,
  onOpenAttachment,
}) => {
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const todayStr = toLocalDateStr(new Date());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const gridBodyRef = useRef<HTMLDivElement | null>(null);

  const [popout, setPopout] = useState<PopoutTabState | null>(null);
  const [openLooseDay, setOpenLooseDay] = useState<string | null>(null);
  const [looseInput, setLooseInput] = useState('');
  const [drag, setDrag] = useState<DragInteraction | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = 7 * HOUR_HEIGHT_WEEK - 16;
    }
  }, []);

  const occurrencesByDate = useMemo(() => {
    const map = new Map<string, EventOccurrence[]>();
    for (const d of weekDates) map.set(d, []);
    for (const occ of occurrences) {
      const list = map.get(occ.displayDate);
      if (list) list.push(occ);
    }
    return map;
  }, [occurrences, weekDates]);

  const yToMinutes = (clientY: number): number => {
    const grid = gridBodyRef.current;
    if (!grid) return 0;
    const rect = grid.getBoundingClientRect();
    const relY = clientY - rect.top;
    const mins = (relY / HOUR_HEIGHT_WEEK) * 60;
    return clampMinutes(snapMinutes(mins), 0, MINUTES_IN_DAY);
  };

  const xToDayIndex = (clientX: number): number => {
    const grid = gridBodyRef.current;
    if (!grid) return 0;
    const rect = grid.getBoundingClientRect();
    const timeColWidth = 56;
    const colsWidth = Math.max(1, rect.width - timeColWidth);
    const relX = clientX - rect.left - timeColWidth;
    return Math.min(6, Math.max(0, Math.floor((relX / colsWidth) * 7)));
  };

  useEffect(() => {
    if (!drag) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (drag.mode === 'create') {
        const cur = yToMinutes(e.clientY);
        setDrag((prev) =>
          prev && prev.mode === 'create' ? {...prev, currentMinutes: cur} : prev
        );
      } else if (drag.mode === 'move') {
        const dx = Math.abs(e.clientX - drag.startClientX);
        const dy = Math.abs(e.clientY - drag.startClientY);
        const moved = drag.hasMoved || dx > 5 || dy > 5;
        const nextDay = xToDayIndex(e.clientX);
        const pointerMins = yToMinutes(e.clientY);
        const nextStart = clampMinutes(
          snapMinutes(pointerMins - drag.offsetMinutes),
          0,
          MINUTES_IN_DAY - drag.durationMinutes
        );
        setDrag((prev) =>
          prev && prev.mode === 'move'
            ? {
                ...prev,
                hasMoved: moved,
                currentDayIndex: nextDay,
                currentStartMinutes: nextStart,
              }
            : prev
        );
      } else if (drag.mode === 'resize') {
        const pointerMins = yToMinutes(e.clientY);
        const nextEnd = clampMinutes(
          Math.max(drag.occ.startMinutes + 15, pointerMins),
          drag.occ.startMinutes + 15,
          MINUTES_IN_DAY
        );
        setDrag((prev) =>
          prev && prev.mode === 'resize'
            ? {...prev, currentEndMinutes: nextEnd, hasResized: true}
            : prev
        );
      }
    };

    const handlePointerUp = () => {
      if (drag.mode === 'create') {
        const startM = Math.min(drag.startMinutes, drag.currentMinutes);
        const rawEndM = Math.max(drag.startMinutes, drag.currentMinutes);
        const endM = Math.max(startM + 30, rawEndM === startM ? startM + 60 : rawEndM);
        const dateStr = weekDates[drag.dayIndex];
        onCreateEventAt(
          dateStr,
          minutesToTimeStr(startM),
          minutesToTimeStr(clampMinutes(endM, 15, MINUTES_IN_DAY))
        );
      } else if (drag.mode === 'move') {
        if (!drag.hasMoved) {
          onOpenDay(drag.occ.displayDate, drag.occ.occurrenceKey);
        } else {
          const targetDate = weekDates[drag.currentDayIndex];
          const changedDate = targetDate !== drag.occ.displayDate;
          const changedTime = drag.currentStartMinutes !== drag.occ.startMinutes;
          if (changedDate || changedTime) {
            const newStartIso = dateAndTimeToIso(
              targetDate,
              minutesToTimeStr(drag.currentStartMinutes)
            );
            const newEndIso = dateAndTimeToIso(
              targetDate,
              minutesToTimeStr(drag.currentStartMinutes + drag.durationMinutes)
            );
            onMoveOrResize(drag.occ.event, drag.occ.originalDate, newStartIso, newEndIso);
          }
        }
      } else if (drag.mode === 'resize') {
        if (drag.hasResized && drag.currentEndMinutes !== drag.occ.endMinutes) {
          const newStartIso = dateAndTimeToIso(
            drag.occ.displayDate,
            minutesToTimeStr(drag.occ.startMinutes)
          );
          const newEndIso = dateAndTimeToIso(
            drag.occ.displayDate,
            minutesToTimeStr(drag.currentEndMinutes)
          );
          onMoveOrResize(drag.occ.event, drag.occ.originalDate, newStartIso, newEndIso);
        }
      }
      setDrag(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [drag, weekDates, onCreateEventAt, onMoveOrResize, onOpenDay]);

  const hours = Array.from({length: 24}, (_, i) => i);

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Sub-toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 lg:px-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectDate(addDays(selectedDate, -7))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            aria-label="Vorherige Woche"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectDate(todayStr)}
            className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Heute
          </button>
          <button
            type="button"
            onClick={() => onSelectDate(addDays(selectedDate, 7))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            aria-label="Nächste Woche"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <h2 className="ml-2 font-mono-tabular text-sm font-semibold text-slate-900">
            {formatWeekRangeLabel(weekDates)}
          </h2>
        </div>

        <p className="hidden text-xs text-slate-500 md:block">
          Klick &amp; Ziehen im Raster für neuen Termin · Klick auf Tab-Plättchen für Vorschau · Klick auf Termin für Tagesansicht
        </p>
      </div>

      {/* Day Column Headers */}
      <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-slate-200 bg-slate-50/70 pr-[6px]">
        <div className="flex items-center justify-center border-r border-slate-200 py-2 text-[11px] font-medium text-slate-400">
          Zeit
        </div>
        {weekDates.map((dateStr) => {
          const isToday = dateStr === todayStr;
          const looseForDay = getLooseTodosForDate(allTodos, dateStr);
          const openCount = looseForDay.filter(
            (t) => !isTodoCompletedOnDate(completions, t.id, dateStr)
          ).length;
          const isLooseOpen = openLooseDay === dateStr;

          return (
            <div
              key={dateStr}
              className="relative flex items-center justify-between gap-1 border-r border-slate-200/80 px-2 py-2 last:border-r-0"
            >
              <button
                type="button"
                onClick={() => onOpenDay(dateStr)}
                className="flex min-w-0 items-baseline gap-1.5 rounded-md px-1.5 py-0.5 text-left hover:bg-slate-200/60 transition-colors"
                title="Tagesansicht öffnen"
              >
                <span
                  className={`text-xs font-medium ${
                    isToday ? 'text-blue-600' : 'text-slate-500'
                  }`}
                >
                  {formatWeekdayShort(dateStr)}
                </span>
                <span
                  className={`font-mono-tabular text-sm font-semibold ${
                    isToday
                      ? 'inline-flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white'
                      : 'text-slate-900'
                  }`}
                >
                  {formatDayNumber(dateStr)}
                </span>
              </button>

              {/* Lose Tages-To-Dos indicator */}
              <button
                type="button"
                onClick={() => {
                  setOpenLooseDay(isLooseOpen ? null : dateStr);
                  setLooseInput('');
                }}
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors ${
                  looseForDay.length > 0
                    ? openCount > 0
                      ? 'bg-slate-200/75 text-slate-800 hover:bg-slate-300/70'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'text-slate-400 hover:bg-slate-200/50 hover:text-slate-600'
                }`}
                title="Lose Tages-To-Dos"
              >
                <ListTodo className="h-3.5 w-3.5" />
                {looseForDay.length > 0 && (
                  <span className="font-mono-tabular">{openCount}</span>
                )}
              </button>

              {/* Loose Day Todos Popover */}
              {isLooseOpen && (
                <div className="absolute left-0 top-full z-40 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Tages-To-Dos · {formatDayNumber(dateStr)}.
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenLooseDay(null)}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {looseForDay.length === 0 ? (
                    <p className="py-2 text-xs text-slate-400">Keine losen To-Dos für diesen Tag.</p>
                  ) : (
                    <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                      {looseForDay.map((todo) => {
                        const done = isTodoCompletedOnDate(completions, todo.id, dateStr);
                        return (
                          <li key={todo.id}>
                            <button
                              type="button"
                              onClick={() => onToggleTodo(todo.id, dateStr)}
                              className="flex w-full items-start gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-slate-50"
                            >
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  done
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                              >
                                {done && <Check className="h-3 w-3" />}
                              </span>
                              <span
                                className={`flex-1 ${
                                  done ? 'text-slate-400 line-through' : 'text-slate-800'
                                }`}
                              >
                                {todo.title}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <form
                    className="mt-2.5 flex gap-1.5 border-t border-slate-100 pt-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!looseInput.trim()) return;
                      await onQuickAddLooseTodo(looseInput.trim(), dateStr);
                      setLooseInput('');
                    }}
                  >
                    <input
                      type="text"
                      value={looseInput}
                      onChange={(e) => setLooseInput(e.target.value)}
                      placeholder="Neues Tages-To-Do..."
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                      aria-label="Hinzufügen"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Scrollable 24h Time Grid */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 overflow-y-auto overflow-x-hidden"
        onClick={() => {
          if (popout) setPopout(null);
        }}
      >
        <div
          ref={gridBodyRef}
          className="relative grid grid-cols-[56px_repeat(7,minmax(0,1fr))]"
          style={{height: 24 * HOUR_HEIGHT_WEEK}}
        >
          {/* Left Time Ruler */}
          <div className="relative border-r border-slate-200 bg-slate-50/40 select-none">
            {hours.map((h) => (
              <div
                key={h}
                className="relative border-b border-slate-100"
                style={{height: HOUR_HEIGHT_WEEK}}
              >
                <span className="font-mono-tabular absolute -top-2 right-2 bg-white/80 px-0.5 text-[10px] font-medium text-slate-400">
                  {String(h).padStart(2, '0')}:00
                </span>
              </div>
            ))}
          </div>

          {/* 7 Weekday Columns */}
          {weekDates.map((dateStr, dayIndex) => {
            const dayOccs = occurrencesByDate.get(dateStr) || [];
            const isToday = dateStr === todayStr;

            return (
              <div
                key={dateStr}
                className={`relative border-r border-slate-200/80 last:border-r-0 ${
                  isToday ? 'bg-blue-50/20' : ''
                }`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  // Ignore clicks on event cards/popouts
                  if ((e.target as HTMLElement).closest('[data-event-block="true"]')) return;
                  setPopout(null);
                  setOpenLooseDay(null);
                  const startM = yToMinutes(e.clientY);
                  setDrag({
                    mode: 'create',
                    dayIndex,
                    startMinutes: startM,
                    currentMinutes: startM,
                  });
                }}
              >
                {/* Hour lines */}
                {hours.map((h) => (
                  <div
                    key={h}
                    className="border-b border-slate-100"
                    style={{height: HOUR_HEIGHT_WEEK}}
                  >
                    <div
                      className="border-b border-dotted border-slate-100/80"
                      style={{height: HOUR_HEIGHT_WEEK / 2}}
                    />
                  </div>
                ))}

                {/* Drag-to-Create Preview Box */}
                {drag && drag.mode === 'create' && drag.dayIndex === dayIndex && (
                  <div
                    className="pointer-events-none absolute left-1 right-1 z-30 rounded-lg border border-blue-500 bg-blue-500/15 px-2 py-1"
                    style={{
                      top:
                        (Math.min(drag.startMinutes, drag.currentMinutes) / 60) *
                        HOUR_HEIGHT_WEEK,
                      height: Math.max(
                        18,
                        (Math.max(
                          30,
                          Math.abs(drag.currentMinutes - drag.startMinutes)
                        ) /
                          60) *
                          HOUR_HEIGHT_WEEK
                      ),
                    }}
                  >
                    <span className="font-mono-tabular text-[11px] font-semibold text-blue-800">
                      {minutesToTimeStr(Math.min(drag.startMinutes, drag.currentMinutes))} –{' '}
                      {minutesToTimeStr(
                        Math.max(
                          Math.min(drag.startMinutes, drag.currentMinutes) + 30,
                          Math.max(drag.startMinutes, drag.currentMinutes)
                        )
                      )}
                    </span>
                  </div>
                )}

                {/* Event Blocks */}
                {dayOccs.map((occ) => {
                  const isBeingMoved =
                    drag?.mode === 'move' &&
                    drag.hasMoved &&
                    drag.occ.occurrenceKey === occ.occurrenceKey;
                  const isBeingResized =
                    drag?.mode === 'resize' &&
                    drag.occ.occurrenceKey === occ.occurrenceKey;

                  const effectiveEndMinutes = isBeingResized
                    ? drag.currentEndMinutes
                    : occ.endMinutes;

                  const topPx = (occ.startMinutes / 60) * HOUR_HEIGHT_WEEK;
                  const heightPx = Math.max(
                    24,
                    ((effectiveEndMinutes - occ.startMinutes) / 60) * HOUR_HEIGHT_WEEK
                  );

                  const theme = computeEventTheme(occ.colorHex);

                  // Staggered 70% width when overlapping so underlying event remains visible & clickable
                  const isOverlapping = occ.overlapCount > 1;
                  const widthPct = isOverlapping ? 70 : 100;
                  const stepPct =
                    occ.overlapCount > 1 ? 30 / (occ.overlapCount - 1) : 0;
                  const leftPct = occ.overlapIndex * stepPct;

                  // Combine Todos & Attachments for right-edge tab plättchen
                  const tabItems: Array<
                    | {kind: 'todo'; id: string; label: string; todo: TodoItem}
                    | {kind: 'attachment'; id: string; label: string; att: AttachmentItem}
                  > = [
                    ...occ.todos.map((t) => ({
                      kind: 'todo' as const,
                      id: t.id,
                      label: t.title,
                      todo: t,
                    })),
                    ...occ.attachments.map((a) => ({
                      kind: 'attachment' as const,
                      id: a.id,
                      label: a.title,
                      att: a,
                    })),
                  ];

                  const activePopoutForThis =
                    popout?.occurrenceKey === occ.occurrenceKey ? popout : null;

                  // Flip popout left if on Sat/Sun (dayIndex >= 5)
                  const popoutLeftSide = dayIndex >= 5;

                  return (
                    <div
                      key={occ.occurrenceKey}
                      data-event-block="true"
                      className={`group absolute z-10 select-none ${
                        isBeingMoved ? 'opacity-35' : 'hover:z-30'
                      } ${activePopoutForThis ? 'z-40' : ''}`}
                      style={{
                        top: topPx,
                        height: heightPx,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 12px)`,
                      }}
                    >
                      {/* Main Event Card */}
                      <div
                        className="relative flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-lg border px-2 py-1 shadow-xs transition-shadow hover:shadow-md"
                        style={{
                          backgroundColor: theme.surfaceBg,
                          borderColor: theme.surfaceBorder,
                          color: theme.surfaceText,
                        }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          if ((e.target as HTMLElement).closest('[data-no-drag="true"]')) {
                            return;
                          }
                          e.stopPropagation();
                          const pointerMins = yToMinutes(e.clientY);
                          setDrag({
                            mode: 'move',
                            occ,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            originDayIndex: dayIndex,
                            durationMinutes: occ.endMinutes - occ.startMinutes,
                            offsetMinutes: Math.max(0, pointerMins - occ.startMinutes),
                            currentDayIndex: dayIndex,
                            currentStartMinutes: occ.startMinutes,
                            hasMoved: false,
                          });
                        }}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="truncate text-xs font-semibold leading-tight">
                            {occ.title}
                          </span>
                          <div className="flex shrink-0 items-center gap-0.5">
                            {occ.isRecurring && (
                              <Repeat className="h-3 w-3 opacity-80" />
                            )}
                            <button
                              type="button"
                              data-no-drag="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEditEvent(occ, true);
                              }}
                              className="rounded p-0.5 opacity-0 transition-opacity hover:bg-black/15 group-hover:opacity-100"
                              title="Termin & Wiederholungen bearbeiten"
                              aria-label="Termin bearbeiten"
                            >
                              <Settings2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {heightPx >= 38 && (
                          <div
                            className="font-mono-tabular mt-0.5 truncate text-[10px]"
                            style={{color: theme.surfaceMutedText}}
                          >
                            {minutesToTimeStr(occ.startMinutes)}–
                            {minutesToTimeStr(effectiveEndMinutes)}
                          </div>
                        )}

                        {heightPx >= 64 && occ.subEvents.length > 0 && (
                          <div className="mt-1 space-y-0.5 overflow-hidden">
                            {occ.subEvents.slice(0, 3).map((se) => (
                              <div
                                key={se.id}
                                className="truncate rounded px-1 py-0.5 text-[10px]"
                                style={{backgroundColor: theme.subEventBg}}
                              >
                                {se.title}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Bottom Resize Handle */}
                        <div
                          data-no-drag="true"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              mode: 'resize',
                              occ,
                              currentEndMinutes: occ.endMinutes,
                              hasResized: false,
                            });
                          }}
                          className="absolute bottom-0 left-0 right-0 h-2 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100"
                          title="Länge anpassen"
                        >
                          <div className="mx-auto mt-0.5 h-0.5 w-6 rounded-full bg-current opacity-60" />
                        </div>
                      </div>

                      {/* Right-Edge Tab Plättchen */}
                      {tabItems.length > 0 && (
                        <div
                          data-no-drag="true"
                          className="absolute -right-2.5 top-1 z-20 flex flex-col"
                        >
                          {tabItems.slice(0, 6).map((item, idx) => {
                            const isActive =
                              activePopoutForThis?.itemId === item.id;
                            const isDone =
                              item.kind === 'todo' &&
                              isTodoCompletedOnDate(
                                completions,
                                item.id,
                                occ.displayDate
                              );
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isActive) {
                                    setPopout(null);
                                  } else {
                                    setPopout({
                                      occurrenceKey: occ.occurrenceKey,
                                      itemType: item.kind,
                                      itemId: item.id,
                                    });
                                  }
                                }}
                                style={{
                                  backgroundColor: isActive ? theme.base : theme.lightBg,
                                  borderColor: theme.surfaceBorder,
                                  color: isActive ? theme.surfaceText : theme.lightText,
                                  marginTop: idx === 0 ? 0 : -4,
                                }}
                                className="flex h-5 w-4 items-center justify-center rounded-r-md border text-[9px] font-bold shadow-xs transition-transform hover:translate-x-0.5"
                                title={item.label}
                              >
                                {item.kind === 'todo' ? (
                                  isDone ? (
                                    <Check className="h-2.5 w-2.5" />
                                  ) : (
                                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                  )
                                ) : (
                                  <FileText className="h-2.5 w-2.5" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Popout Box over adjacent columns */}
                      {activePopoutForThis && (
                        <div
                          data-no-drag="true"
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute top-0 z-50 w-64 rounded-xl border bg-white p-3 shadow-2xl ${
                            popoutLeftSide ? 'right-full mr-2' : 'left-full ml-3'
                          }`}
                          style={{borderColor: theme.lightBorder}}
                        >
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span
                              className="truncate text-xs font-semibold"
                              style={{color: theme.lightText}}
                            >
                              {occ.title}
                            </span>
                            <button
                              type="button"
                              onClick={() => setPopout(null)}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {/* Focused Item */}
                          {(() => {
                            const selectedTab = tabItems.find(
                              (t) => t.id === activePopoutForThis.itemId
                            );
                            if (!selectedTab) return null;

                            if (selectedTab.kind === 'todo') {
                              const done = isTodoCompletedOnDate(
                                completions,
                                selectedTab.id,
                                occ.displayDate
                              );
                              const sub = selectedTab.todo.sub_event_id
                                ? occ.subEvents.find(
                                    (s) => s.id === selectedTab.todo.sub_event_id
                                  )
                                : null;
                              return (
                                <div
                                  className="rounded-lg border p-2.5"
                                  style={{
                                    backgroundColor: theme.lightBg,
                                    borderColor: theme.lightBorder,
                                  }}
                                >
                                  {sub && (
                                    <div className="mb-1 text-[10px] font-medium text-slate-500">
                                      Unterbereich: {sub.title}
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onToggleTodo(selectedTab.id, occ.displayDate)
                                    }
                                    className="flex w-full items-start gap-2 text-left"
                                  >
                                    <span
                                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                        done
                                          ? 'border-blue-600 bg-blue-600 text-white'
                                          : 'border-slate-400 bg-white'
                                      }`}
                                    >
                                      {done && <Check className="h-3 w-3" />}
                                    </span>
                                    <span
                                      className={`text-xs font-medium ${
                                        done
                                          ? 'text-slate-400 line-through'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      {selectedTab.label}
                                    </span>
                                  </button>
                                </div>
                              );
                            }

                            return (
                              <div
                                className="rounded-lg border p-2.5"
                                style={{
                                  backgroundColor: theme.lightBg,
                                  borderColor: theme.lightBorder,
                                }}
                              >
                                <div className="mb-1.5 text-xs font-medium text-slate-900">
                                  {selectedTab.label}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onOpenAttachment(selectedTab.att)}
                                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 text-xs font-medium text-slate-800 shadow-xs hover:bg-slate-50"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  <span>
                                    {selectedTab.att.type === 'link'
                                      ? 'Link öffnen'
                                      : 'Dokument öffnen'}
                                  </span>
                                </button>
                              </div>
                            );
                          })()}

                          {tabItems.length > 1 && (
                            <div className="mt-2.5 border-t border-slate-100 pt-2">
                              <div className="mb-1 text-[10px] font-medium text-slate-400">
                                Weitere Elemente ({tabItems.length - 1})
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {tabItems
                                  .filter((t) => t.id !== activePopoutForThis.itemId)
                                  .map((t) => (
                                    <button
                                      key={t.id}
                                      type="button"
                                      onClick={() =>
                                        setPopout({
                                          occurrenceKey: occ.occurrenceKey,
                                          itemType: t.kind,
                                          itemId: t.id,
                                        })
                                      }
                                      className="max-w-full truncate rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100"
                                    >
                                      {t.label}
                                    </button>
                                  ))}
                              </div>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => onOpenDay(occ.displayDate, occ.occurrenceKey)}
                            className="mt-2.5 w-full rounded-lg border border-slate-200 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            In Tagesansicht öffnen
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Drag-to-Move Ghost Indicator */}
                {drag &&
                  drag.mode === 'move' &&
                  drag.hasMoved &&
                  drag.currentDayIndex === dayIndex && (
                    <div
                      className="pointer-events-none absolute left-1 right-1 z-40 rounded-lg border-2 border-dashed border-slate-900 bg-slate-900/10 px-2 py-1"
                      style={{
                        top: (drag.currentStartMinutes / 60) * HOUR_HEIGHT_WEEK,
                        height: Math.max(
                          24,
                          (drag.durationMinutes / 60) * HOUR_HEIGHT_WEEK
                        ),
                      }}
                    >
                      <span className="font-mono-tabular text-[11px] font-semibold text-slate-900">
                        {minutesToTimeStr(drag.currentStartMinutes)} –{' '}
                        {minutesToTimeStr(
                          drag.currentStartMinutes + drag.durationMinutes
                        )}
                      </span>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
