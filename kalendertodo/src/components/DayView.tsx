import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Link2,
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
  formatGermanDateFull,
  HOUR_HEIGHT_DAY,
  MINUTES_IN_DAY,
  minutesToTimeStr,
  snapMinutes,
  toLocalDateStr,
} from '../utils/date';
import {getLooseTodosForDate, isTodoCompletedOnDate} from '../utils/recurrence';

interface DayViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  focusedOccurrenceKey: string | null;
  onFocusOccurrence: (key: string | null) => void;
  occurrences: EventOccurrence[];
  allTodos: TodoItem[];
  completions: TodoCompletion[];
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
  onOpenLooseTodoRecurrence: (todo: TodoItem) => void;
  onOpenAttachment: (att: AttachmentItem) => void;
}

interface RightColumnCard {
  itemId: string;
  kind: 'todo' | 'attachment';
  occurrence: EventOccurrence;
  anchorKey: string; // subEvent id or occurrenceKey
  subEventTitle: string | null;
  todo?: TodoItem;
  attachment?: AttachmentItem;
}

interface ConnectorLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  highlighted: boolean;
}

export const DayView: React.FC<DayViewProps> = ({
  selectedDate,
  onSelectDate,
  focusedOccurrenceKey,
  onFocusOccurrence,
  occurrences,
  allTodos,
  completions,
  onCreateEventAt,
  onEditEvent,
  onMoveOrResize,
  onToggleTodo,
  onQuickAddLooseTodo,
  onOpenLooseTodoRecurrence,
  onOpenAttachment,
}) => {
  const todayStr = toLocalDateStr(new Date());
  const looseTodos = useMemo(
    () => getLooseTodosForDate(allTodos, selectedDate),
    [allTodos, selectedDate]
  );

  const dayOccurrences = useMemo(
    () =>
      occurrences
        .filter((o) => o.displayDate === selectedDate)
        .sort((a, b) => a.startMinutes - b.startMinutes),
    [occurrences, selectedDate]
  );

  // Collapsed individual element IDs (toggled by clicking small tabs on event edge)
  const [collapsedItemIds, setCollapsedItemIds] = useState<Set<string>>(new Set());
  // Mobile portrait overlay sheet state
  const [mobileOverlayOccKey, setMobileOverlayOccKey] = useState<string | null>(null);
  const [looseInput, setLooseInput] = useState('');
  const [isSplitLayout, setIsSplitLayout] = useState<boolean>(false);

  // Drag-to-create or resize on day timeline
  const [createDrag, setCreateDrag] = useState<{
    startMinutes: number;
    currentMinutes: number;
  } | null>(null);
  const [resizeDrag, setResizeDrag] = useState<{
    occ: EventOccurrence;
    endMinutes: number;
  } | null>(null);

  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const timelineLeftRef = useRef<HTMLDivElement | null>(null);
  const splitCanvasRef = useRef<HTMLDivElement | null>(null);
  const anchorRefs = useRef<Map<string, HTMLElement>>(new Map());
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [lines, setLines] = useState<ConnectorLine[]>([]);

  // Detect Desktop OR Mobile Landscape -> Side-by-side split with connecting lines
  useEffect(() => {
    const checkLayout = () => {
      const wide = window.innerWidth >= 768;
      const landscapeMobile = window.innerWidth > window.innerHeight && window.innerWidth >= 560;
      setIsSplitLayout(wide || landscapeMobile);
    };
    checkLayout();
    window.addEventListener('resize', checkLayout);
    return () => window.removeEventListener('resize', checkLayout);
  }, []);

  useEffect(() => {
    const el = timelineScrollRef.current;
    if (el) {
      el.scrollTop = 7 * HOUR_HEIGHT_DAY - 16;
    }
  }, [selectedDate]);

  // Build stacked cards for the right-hand side; if an event is focused, bring its items to top!
  const rightCards = useMemo<RightColumnCard[]>(() => {
    const cards: RightColumnCard[] = [];

    const orderedOccurrences = focusedOccurrenceKey
      ? [
          ...dayOccurrences.filter((o) => o.occurrenceKey === focusedOccurrenceKey),
          ...dayOccurrences.filter((o) => o.occurrenceKey !== focusedOccurrenceKey),
        ]
      : dayOccurrences;

    for (const occ of orderedOccurrences) {
      const subMap = new Map(occ.subEvents.map((s) => [s.id, s]));
      for (const todo of occ.todos) {
        if (collapsedItemIds.has(todo.id)) continue;
        const sub = todo.sub_event_id ? subMap.get(todo.sub_event_id) : undefined;
        cards.push({
          itemId: todo.id,
          kind: 'todo',
          occurrence: occ,
          anchorKey: sub ? `sub::${occ.occurrenceKey}::${sub.id}` : `ev::${occ.occurrenceKey}`,
          subEventTitle: sub ? sub.title : null,
          todo,
        });
      }
      for (const att of occ.attachments) {
        if (collapsedItemIds.has(att.id)) continue;
        const sub = att.sub_event_id ? subMap.get(att.sub_event_id) : undefined;
        cards.push({
          itemId: att.id,
          kind: 'attachment',
          occurrence: occ,
          anchorKey: sub ? `sub::${occ.occurrenceKey}::${sub.id}` : `ev::${occ.occurrenceKey}`,
          subEventTitle: sub ? sub.title : null,
          attachment: att,
        });
      }
    }
    return cards;
  }, [dayOccurrences, focusedOccurrenceKey, collapsedItemIds]);

  const recomputeLines = useCallback(() => {
    if (!isSplitLayout || !splitCanvasRef.current) {
      setLines([]);
      return;
    }

    const canvasRect = splitCanvasRef.current.getBoundingClientRect();
    const nextLines: ConnectorLine[] = [];

    for (const card of rightCards) {
      const cardEl = cardRefs.current.get(card.itemId);
      const anchorEl =
        anchorRefs.current.get(card.anchorKey) ||
        anchorRefs.current.get(`ev::${card.occurrence.occurrenceKey}`);

      if (!cardEl || !anchorEl) continue;

      const aRect = anchorEl.getBoundingClientRect();
      const cRect = cardEl.getBoundingClientRect();

      const x1 = aRect.right - canvasRect.left;
      const y1 = aRect.top + aRect.height / 2 - canvasRect.top;
      const x2 = cRect.left - canvasRect.left;
      const y2 = cRect.top + cRect.height / 2 - canvasRect.top;

      // Only draw if within reasonable viewport bounds
      const theme = computeEventTheme(card.occurrence.colorHex);
      nextLines.push({
        id: card.itemId,
        x1,
        y1,
        x2,
        y2,
        color: theme.connectorStroke,
        highlighted:
          focusedOccurrenceKey === null ||
          focusedOccurrenceKey === card.occurrence.occurrenceKey,
      });
    }

    setLines(nextLines);
  }, [isSplitLayout, rightCards, focusedOccurrenceKey]);

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(recomputeLines);
    return () => cancelAnimationFrame(frame);
  }, [recomputeLines]);

  useEffect(() => {
    const onResize = () => requestAnimationFrame(recomputeLines);
    window.addEventListener('resize', onResize);
    const scroller = timelineScrollRef.current;
    scroller?.addEventListener('scroll', onResize, {passive: true});
    return () => {
      window.removeEventListener('resize', onResize);
      scroller?.removeEventListener('scroll', onResize);
    };
  }, [recomputeLines]);

  const yToMinutes = (clientY: number): number => {
    const el = timelineLeftRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const relY = clientY - rect.top;
    return clampMinutes(snapMinutes((relY / HOUR_HEIGHT_DAY) * 60), 0, MINUTES_IN_DAY);
  };

  useEffect(() => {
    if (!createDrag && !resizeDrag) return;
    const onMove = (e: PointerEvent) => {
      if (createDrag) {
        setCreateDrag((prev) =>
          prev ? {...prev, currentMinutes: yToMinutes(e.clientY)} : null
        );
      } else if (resizeDrag) {
        const nextEnd = clampMinutes(
          Math.max(resizeDrag.occ.startMinutes + 15, yToMinutes(e.clientY)),
          resizeDrag.occ.startMinutes + 15,
          MINUTES_IN_DAY
        );
        setResizeDrag((prev) => (prev ? {...prev, endMinutes: nextEnd} : null));
      }
    };
    const onUp = () => {
      if (createDrag) {
        const s = Math.min(createDrag.startMinutes, createDrag.currentMinutes);
        const rawE = Math.max(createDrag.startMinutes, createDrag.currentMinutes);
        const e = Math.max(s + 30, rawE === s ? s + 60 : rawE);
        onCreateEventAt(
          selectedDate,
          minutesToTimeStr(s),
          minutesToTimeStr(clampMinutes(e, 15, MINUTES_IN_DAY))
        );
        setCreateDrag(null);
      } else if (resizeDrag) {
        if (resizeDrag.endMinutes !== resizeDrag.occ.endMinutes) {
          onMoveOrResize(
            resizeDrag.occ.event,
            resizeDrag.occ.originalDate,
            dateAndTimeToIso(
              resizeDrag.occ.displayDate,
              minutesToTimeStr(resizeDrag.occ.startMinutes)
            ),
            dateAndTimeToIso(
              resizeDrag.occ.displayDate,
              minutesToTimeStr(resizeDrag.endMinutes)
            )
          );
        }
        setResizeDrag(null);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [createDrag, resizeDrag, selectedDate, onCreateEventAt, onMoveOrResize]);

  const toggleCollapseItem = (itemId: string) => {
    setCollapsedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const hours = Array.from({length: 24}, (_, i) => i);
  const mobileOverlayOcc = mobileOverlayOccKey
    ? dayOccurrences.find((o) => o.occurrenceKey === mobileOverlayOccKey) || null
    : null;

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Sub-Header: Date Stepper + Focus Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 lg:px-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onFocusOccurrence(null);
              onSelectDate(addDays(selectedDate, -1));
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            aria-label="Vorheriger Tag"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              onFocusOccurrence(null);
              onSelectDate(todayStr);
            }}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Heute
          </button>
          <button
            type="button"
            onClick={() => {
              onFocusOccurrence(null);
              onSelectDate(addDays(selectedDate, 1));
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            aria-label="Nächster Tag"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <h2 className="ml-1 truncate text-sm font-semibold text-slate-900 sm:text-base">
            {formatGermanDateFull(selectedDate)}
          </h2>
        </div>

        {focusedOccurrenceKey && (
          <button
            type="button"
            onClick={() => onFocusOccurrence(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <X className="h-3.5 w-3.5" />
            <span>Fokus aufheben</span>
          </button>
        )}
      </div>

      {/* Loose Day To-Dos Strip */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 lg:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ListTodo className="h-4 w-4 text-slate-500" />
            <span className="text-xs font-semibold text-slate-800">
              Lose Tages-To-Dos ({looseTodos.length})
            </span>
          </div>

          <form
            className="flex w-full max-w-sm items-center gap-1.5 sm:w-auto"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!looseInput.trim()) return;
              await onQuickAddLooseTodo(looseInput.trim(), selectedDate);
              setLooseInput('');
            }}
          >
            <input
              type="text"
              value={looseInput}
              onChange={(e) => setLooseInput(e.target.value)}
              placeholder="Loses To-Do hinzufügen..."
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"
              aria-label="Hinzufügen"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        {looseTodos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {looseTodos.map((todo) => {
              const done = isTodoCompletedOnDate(completions, todo.id, selectedDate);
              return (
                <div
                  key={todo.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTodo(todo.id, selectedDate)}
                    className="flex items-center gap-1.5 text-left"
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded border ${
                        done
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {done && <Check className="h-3 w-3" />}
                    </span>
                    <span className={done ? 'text-slate-400 line-through' : 'text-slate-800'}>
                      {todo.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLooseTodoRecurrence(todo)}
                    className={`rounded p-0.5 hover:bg-slate-100 ${
                      todo.recurrence_rule ? 'text-blue-600' : 'text-slate-400'
                    }`}
                    title="Wiederholung einstellen"
                  >
                    <Settings2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Split Workspace (Desktop/Landscape) OR Compact Timeline (Mobile Portrait) */}
      <div ref={splitCanvasRef} className="relative flex flex-1 overflow-hidden">
        {/* SVG Connecting Lines Layer (Desktop & Mobile Landscape) */}
        {isSplitLayout && lines.length > 0 && (
          <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full">
            {lines.map((ln) => {
              const midX = ln.x1 + Math.max(24, (ln.x2 - ln.x1) * 0.5);
              const d = `M ${ln.x1} ${ln.y1} C ${midX} ${ln.y1}, ${midX} ${ln.y2}, ${ln.x2} ${ln.y2}`;
              return (
                <path
                  key={ln.id}
                  d={d}
                  fill="none"
                  stroke={ln.color}
                  strokeWidth={ln.highlighted ? 1.8 : 1}
                  strokeOpacity={ln.highlighted ? 0.8 : 0.25}
                />
              );
            })}
          </svg>
        )}

        {/* Left Column: Scrollable 24h Day Timeline */}
        <div
          ref={timelineScrollRef}
          className={`overflow-y-auto ${
            isSplitLayout ? 'w-[54%] border-r border-slate-200 lg:w-[56%]' : 'w-full'
          }`}
        >
          <div
            ref={timelineLeftRef}
            className="relative grid grid-cols-[54px_minmax(0,1fr)]"
            style={{height: 24 * HOUR_HEIGHT_DAY}}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if ((e.target as HTMLElement).closest('[data-day-event="true"]')) return;
              setCreateDrag({
                startMinutes: yToMinutes(e.clientY),
                currentMinutes: yToMinutes(e.clientY),
              });
            }}
          >
            {/* Hour labels */}
            <div className="border-r border-slate-200 bg-slate-50/40 select-none">
              {hours.map((h) => (
                <div
                  key={h}
                  className="relative border-b border-slate-100"
                  style={{height: HOUR_HEIGHT_DAY}}
                >
                  <span className="font-mono-tabular absolute -top-2 right-2 bg-white px-0.5 text-[10px] font-medium text-slate-400">
                    {String(h).padStart(2, '0')}:00
                  </span>
                </div>
              ))}
            </div>

            {/* Events Column */}
            <div className="relative pr-5">
              {hours.map((h) => (
                <div
                  key={h}
                  className="border-b border-slate-100"
                  style={{height: HOUR_HEIGHT_DAY}}
                >
                  <div
                    className="border-b border-dotted border-slate-100"
                    style={{height: HOUR_HEIGHT_DAY / 2}}
                  />
                </div>
              ))}

              {/* Drag-to-Create preview */}
              {createDrag && (
                <div
                  className="pointer-events-none absolute left-2 right-6 z-20 rounded-xl border border-blue-500 bg-blue-500/15 px-3 py-1.5"
                  style={{
                    top:
                      (Math.min(createDrag.startMinutes, createDrag.currentMinutes) /
                        60) *
                      HOUR_HEIGHT_DAY,
                    height: Math.max(
                      24,
                      (Math.max(
                        30,
                        Math.abs(createDrag.currentMinutes - createDrag.startMinutes)
                      ) /
                        60) *
                        HOUR_HEIGHT_DAY
                    ),
                  }}
                >
                  <span className="font-mono-tabular text-xs font-semibold text-blue-800">
                    {minutesToTimeStr(
                      Math.min(createDrag.startMinutes, createDrag.currentMinutes)
                    )}{' '}
                    –{' '}
                    {minutesToTimeStr(
                      Math.max(
                        Math.min(createDrag.startMinutes, createDrag.currentMinutes) +
                          30,
                        Math.max(createDrag.startMinutes, createDrag.currentMinutes)
                      )
                    )}
                  </span>
                </div>
              )}

              {dayOccurrences.map((occ) => {
                const isResizing = resizeDrag?.occ.occurrenceKey === occ.occurrenceKey;
                const endMins = isResizing ? resizeDrag.endMinutes : occ.endMinutes;
                const topPx = (occ.startMinutes / 60) * HOUR_HEIGHT_DAY;
                const heightPx = Math.max(
                  36,
                  ((endMins - occ.startMinutes) / 60) * HOUR_HEIGHT_DAY
                );
                const theme = computeEventTheme(occ.colorHex);
                const isFocused = focusedOccurrenceKey === occ.occurrenceKey;
                const isDimmed =
                  focusedOccurrenceKey !== null &&
                  focusedOccurrenceKey !== occ.occurrenceKey;

                const isOverlapping = occ.overlapCount > 1;
                const widthPct = isOverlapping ? 70 : 100;
                const leftPct =
                  occ.overlapCount > 1
                    ? occ.overlapIndex * (30 / (occ.overlapCount - 1))
                    : 0;

                const tabItems = [
                  ...occ.todos.map((t) => ({id: t.id, kind: 'todo' as const, title: t.title})),
                  ...occ.attachments.map((a) => ({
                    id: a.id,
                    kind: 'attachment' as const,
                    title: a.title,
                  })),
                ];

                return (
                  <div
                    key={occ.occurrenceKey}
                    data-day-event="true"
                    ref={(el) => {
                      if (el) anchorRefs.current.set(`ev::${occ.occurrenceKey}`, el);
                      else anchorRefs.current.delete(`ev::${occ.occurrenceKey}`);
                    }}
                    className={`group absolute z-10 select-none transition-opacity ${
                      isFocused ? 'z-20 ring-2 ring-slate-900 ring-offset-2' : ''
                    } ${isDimmed ? 'opacity-55' : ''}`}
                    style={{
                      top: topPx,
                      height: heightPx,
                      left: `calc(${leftPct}% + 8px)`,
                      width: `calc(${widthPct}% - 26px)`,
                    }}
                  >
                    <div
                      onClick={() => {
                        if (isSplitLayout) {
                          onFocusOccurrence(
                            isFocused ? null : occ.occurrenceKey
                          );
                        } else if (tabItems.length > 0) {
                          setMobileOverlayOccKey(occ.occurrenceKey);
                        } else {
                          onEditEvent(occ);
                        }
                      }}
                      className="relative flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-xl border px-3 py-2 shadow-xs transition-shadow hover:shadow-md"
                      style={{
                        backgroundColor: theme.surfaceBg,
                        borderColor: theme.surfaceBorder,
                        color: theme.surfaceText,
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold leading-tight">
                            {occ.title}
                          </h3>
                          <div
                            className="font-mono-tabular mt-0.5 text-[11px]"
                            style={{color: theme.surfaceMutedText}}
                          >
                            {minutesToTimeStr(occ.startMinutes)}–
                            {minutesToTimeStr(endMins)}
                            {occ.categoryName ? ` · ${occ.categoryName}` : ''}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {occ.isRecurring && <Repeat className="h-3.5 w-3.5 opacity-80" />}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditEvent(occ, false);
                            }}
                            className="rounded-md p-1 hover:bg-black/15"
                            title="Termin bearbeiten"
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Sub-events inside block */}
                      {occ.subEvents.length > 0 && heightPx >= 64 && (
                        <div className="mt-2 space-y-1 overflow-y-auto pr-1">
                          {occ.subEvents.map((se) => (
                            <div
                              key={se.id}
                              ref={(el) => {
                                if (el)
                                  anchorRefs.current.set(
                                    `sub::${occ.occurrenceKey}::${se.id}`,
                                    el
                                  );
                                else
                                  anchorRefs.current.delete(
                                    `sub::${occ.occurrenceKey}::${se.id}`
                                  );
                              }}
                              className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs"
                              style={{backgroundColor: theme.subEventBg}}
                            >
                              <span className="truncate font-medium">{se.title}</span>
                              {(se.start_time || se.end_time) && (
                                <span className="font-mono-tabular shrink-0 text-[10px] opacity-85">
                                  {se.start_time || ''}
                                  {se.start_time && se.end_time ? '–' : ''}
                                  {se.end_time || ''}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Bottom Resize Handle */}
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setResizeDrag({occ, endMinutes: occ.endMinutes});
                        }}
                        className="absolute bottom-0 left-0 right-0 h-2.5 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100"
                        title="Dauer ziehen"
                      >
                        <div className="mx-auto mt-1 h-0.5 w-8 rounded-full bg-current opacity-60" />
                      </div>
                    </div>

                    {/* Right-Edge Tabs: Collapse/Expand individual item (Split) OR Open Overlay (Portrait) */}
                    {tabItems.length > 0 && (
                      <div className="absolute -right-3.5 top-2 z-20 flex flex-col">
                        {tabItems.map((item, idx) => {
                          const isCollapsed = collapsedItemIds.has(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isSplitLayout) {
                                  toggleCollapseItem(item.id);
                                } else {
                                  setMobileOverlayOccKey(occ.occurrenceKey);
                                }
                              }}
                              style={{
                                backgroundColor: isCollapsed ? '#E2E8F0' : theme.lightBg,
                                borderColor: theme.surfaceBorder,
                                color: isCollapsed ? '#64748B' : theme.lightText,
                                marginTop: idx === 0 ? 0 : -3,
                              }}
                              className="flex h-6 w-5 items-center justify-center rounded-r-md border text-[10px] font-bold shadow-xs transition-transform hover:translate-x-0.5"
                              title={
                                isSplitLayout
                                  ? `${item.title} ${isCollapsed ? 'ausklappen' : 'einklappen'}`
                                  : `${item.title} öffnen`
                              }
                            >
                              {item.kind === 'todo' ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              ) : (
                                <FileText className="h-3 w-3" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Auto-Expanded Lighter Boxes (Desktop & Mobile Landscape) */}
        {isSplitLayout && (
          <div className="flex-1 overflow-y-auto bg-slate-50/40 p-4 pl-8 lg:p-6 lg:pl-12">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-500">
                To-Dos &amp; Anhänge ({rightCards.length})
              </h3>
              {collapsedItemIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setCollapsedItemIds(new Set())}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Alle wieder ausklappen ({collapsedItemIds.size})
                </button>
              )}
            </div>

            {rightCards.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-400">
                Keine eingeblendeten To-Dos oder Anhänge für die Termine dieses Tages.
              </div>
            ) : (
              <div className="space-y-2">
                {rightCards.map((card) => {
                  const theme = computeEventTheme(card.occurrence.colorHex);
                  const isDimmed =
                    focusedOccurrenceKey !== null &&
                    focusedOccurrenceKey !== card.occurrence.occurrenceKey;

                  if (card.kind === 'todo' && card.todo) {
                    const done = isTodoCompletedOnDate(
                      completions,
                      card.todo.id,
                      selectedDate
                    );
                    return (
                      <div
                        key={card.itemId}
                        ref={(el) => {
                          if (el) cardRefs.current.set(card.itemId, el);
                          else cardRefs.current.delete(card.itemId);
                        }}
                        style={{
                          backgroundColor: theme.lightBg,
                          borderColor: theme.lightBorder,
                          color: theme.lightText,
                        }}
                        className={`rounded-xl border px-3 py-2 transition-opacity ${
                          isDimmed ? 'opacity-45' : 'shadow-2xs'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onToggleTodo(card.todo!.id, selectedDate)}
                            className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                done
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-current/40 bg-white/80'
                              }`}
                            >
                              {done && <Check className="h-3 w-3" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-xs font-medium leading-snug ${
                                  done ? 'line-through opacity-55' : ''
                                }`}
                              >
                                {card.todo.title}
                              </div>
                              <div className="mt-0.5 truncate text-[10px] opacity-75">
                                {card.occurrence.title}
                                {card.subEventTitle ? ` · ${card.subEventTitle}` : ''}
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleCollapseItem(card.itemId)}
                            className="rounded p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100"
                            title="Einklappen"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  if (card.kind === 'attachment' && card.attachment) {
                    return (
                      <div
                        key={card.itemId}
                        ref={(el) => {
                          if (el) cardRefs.current.set(card.itemId, el);
                          else cardRefs.current.delete(card.itemId);
                        }}
                        style={{
                          backgroundColor: theme.lightBg,
                          borderColor: theme.lightBorder,
                          color: theme.lightText,
                        }}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-opacity ${
                          isDimmed ? 'opacity-45' : 'shadow-2xs'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenAttachment(card.attachment!)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          {card.attachment.type === 'link' ? (
                            <Link2 className="h-4 w-4 shrink-0" />
                          ) : (
                            <FileText className="h-4 w-4 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium underline-offset-2 hover:underline">
                              {card.attachment.title}
                            </div>
                            <div className="truncate text-[10px] opacity-75">
                              {card.occurrence.title}
                              {card.subEventTitle ? ` · ${card.subEventTitle}` : ''}
                            </div>
                          </div>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCollapseItem(card.itemId)}
                          className="rounded p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100"
                          title="Einklappen"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  }

                  return null;
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile Portrait Overlay for Event To-Dos & Attachments */}
      {!isSplitLayout && mobileOverlayOcc && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs"
          onClick={() => setMobileOverlayOccKey(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl bg-white p-5 pb-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />
            {(() => {
              const theme = computeEventTheme(mobileOverlayOcc.colorHex);
              const subMap = new Map(mobileOverlayOcc.subEvents.map((s) => [s.id, s]));
              return (
                <>
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {mobileOverlayOcc.title}
                      </h3>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {minutesToTimeStr(mobileOverlayOcc.startMinutes)}–
                        {minutesToTimeStr(mobileOverlayOcc.endMinutes)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileOverlayOccKey(null);
                          onEditEvent(mobileOverlayOcc);
                        }}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
                      >
                        Bearbeiten
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileOverlayOccKey(null)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-[55vh] space-y-2 overflow-y-auto">
                    {mobileOverlayOcc.todos.map((todo) => {
                      const done = isTodoCompletedOnDate(
                        completions,
                        todo.id,
                        selectedDate
                      );
                      const sub = todo.sub_event_id ? subMap.get(todo.sub_event_id) : null;
                      return (
                        <button
                          key={todo.id}
                          type="button"
                          onClick={() => onToggleTodo(todo.id, selectedDate)}
                          style={{
                            backgroundColor: theme.lightBg,
                            borderColor: theme.lightBorder,
                            color: theme.lightText,
                          }}
                          className="flex min-h-[44px] w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left"
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                              done
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-current/40 bg-white'
                            }`}
                          >
                            {done && <Check className="h-3.5 w-3.5" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-sm font-medium ${
                                done ? 'line-through opacity-55' : ''
                              }`}
                            >
                              {todo.title}
                            </div>
                            {sub && (
                              <div className="text-xs opacity-75">
                                Unterbereich: {sub.title}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}

                    {mobileOverlayOcc.attachments.map((att) => {
                      const sub = att.sub_event_id ? subMap.get(att.sub_event_id) : null;
                      return (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => onOpenAttachment(att)}
                          style={{
                            backgroundColor: theme.lightBg,
                            borderColor: theme.lightBorder,
                            color: theme.lightText,
                          }}
                          className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {att.type === 'link' ? (
                              <Link2 className="h-4 w-4 shrink-0" />
                            ) : (
                              <FileText className="h-4 w-4 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {att.title}
                              </div>
                              {sub && (
                                <div className="text-xs opacity-75">
                                  Unterbereich: {sub.title}
                                </div>
                              )}
                            </div>
                          </div>
                          <ExternalLink className="h-4 w-4 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
