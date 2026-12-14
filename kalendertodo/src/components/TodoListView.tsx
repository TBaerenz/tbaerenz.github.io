import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {motion} from 'motion/react';
import {
  ArrowRightLeft,
  Cake,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Pencil,
  Repeat,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AttachmentItem,
  CalendarEvent,
  Category,
  EventException,
  EventOccurrence,
  SubEvent,
  TodoCompletion,
  TodoItem,
  TodoPriority,
  TodoSubtask,
} from '../types/planner';
import {
  addDays,
  formatDayNumber,
  formatGermanDateFull,
  formatWeekdayShort,
  minutesToTimeStr,
  parseLocalDate,
  toLocalDateStr,
} from '../utils/date';
import {
  compareTodosByPriority,
  expandEventsForDates,
  getLooseTodosForDate,
  getPriorityMeta,
  isSubtaskCompletedOnDate,
  isTodoCompletedOnDate,
  nextTodoPriority,
  normalizeTodoPriority,
} from '../utils/recurrence';
import {TodoMovePopover} from './TodoMovePopover';

type ScopeMode = 'day' | 'multi' | 'range' | 'all';
type SortMode = 'chronological' | 'priority';

const TODO_SORT_STORAGE_KEY = 'kalendertodo-todolist-sort';

interface TodoListViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  onOpenDay: (
    dateStr: string,
    focusOccurrenceKey?: string,
    highlightTodoId?: string
  ) => void;
  events: CalendarEvent[];
  exceptions: EventException[];
  categories: Category[];
  subEvents: SubEvent[];
  attachments: AttachmentItem[];
  allTodos: TodoItem[];
  completions: TodoCompletion[];
  onToggleTodo: (todoId: string, dateStr: string) => void;
  onQuickAddLooseTodo: (
    title: string,
    dateStr: string,
    priority?: TodoPriority,
    isStarred?: boolean
  ) => Promise<void>;
  onUpdateTodoFields: (
    todoId: string,
    patch: {
      title?: string;
      priority?: TodoPriority;
      subtasks?: TodoSubtask[];
      is_starred?: boolean;
      is_birthday?: boolean;
    }
  ) => Promise<void>;
  onToggleTodoSubtask: (
    todoId: string,
    subtaskId: string,
    dateStr: string,
    isRecurringContext: boolean
  ) => Promise<void>;
  onAddTodoSubtask: (todoId: string, title: string) => Promise<void>;
  onDeleteTodoSubtask: (todoId: string, subtaskId: string) => Promise<void>;
  onDeleteTodo: (todoId: string) => Promise<void>;
  onReassignTodo: (
    todoId: string,
    targetEventId: string | null,
    targetSubEventId: string | null,
    fallbackDueDate?: string
  ) => Promise<void>;
  onOpenLooseTodoRecurrence?: (todo: TodoItem) => void;
}

interface UnifiedTodoRow {
  rowKey: string;
  todo: TodoItem;
  dateStr: string;
  occurrenceKey: string | null;
  sourceLabel: string;
  subLabel: string | null;
  colorHex: string;
  isLoose: boolean;
  isRecurringContext: boolean;
  sortMinutes: number | null;
  timeLabel: string | null;
  isUndated?: boolean;
}

function timeStrToMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function compareRowsChronological(a: UnifiedTodoRow, b: UnifiedTodoRow): number {
  const aUndated = a.isUndated ? 1 : 0;
  const bUndated = b.isUndated ? 1 : 0;
  if (aUndated !== bUndated) return aUndated - bUndated;

  if (a.dateStr !== b.dateStr) {
    return a.dateStr.localeCompare(b.dateStr);
  }

  const aUntimed = a.sortMinutes === null ? 1 : 0;
  const bUntimed = b.sortMinutes === null ? 1 : 0;
  if (aUntimed !== bUntimed) return aUntimed - bUntimed;

  if (a.sortMinutes !== null && b.sortMinutes !== null && a.sortMinutes !== b.sortMinutes) {
    return a.sortMinutes - b.sortMinutes;
  }

  const orderDiff = (a.todo.sort_order ?? 0) - (b.todo.sort_order ?? 0);
  if (orderDiff !== 0) return orderDiff;

  return (a.todo.created_at || '').localeCompare(b.todo.created_at || '');
}

function buildDateSequence(startStr: string, endStr: string, maxDays = 180): string[] {
  if (!startStr || !endStr || endStr < startStr) return startStr ? [startStr] : [];
  const res: string[] = [];
  let cur = startStr;
  for (let i = 0; i < maxDays; i++) {
    res.push(cur);
    if (cur === endStr) break;
    cur = addDays(cur, 1);
  }
  return res;
}

export const TodoListView: React.FC<TodoListViewProps> = ({
  selectedDate,
  onSelectDate,
  onOpenDay,
  events,
  exceptions,
  categories,
  subEvents,
  attachments,
  allTodos,
  completions,
  onToggleTodo,
  onQuickAddLooseTodo,
  onUpdateTodoFields,
  onToggleTodoSubtask,
  onAddTodoSubtask,
  onDeleteTodoSubtask,
  onDeleteTodo,
  onReassignTodo,
  onOpenLooseTodoRecurrence,
}) => {
  const todayStr = toLocalDateStr(new Date());
  const [scopeMode, setScopeMode] = useState<ScopeMode>(() => {
    try {
      const saved = localStorage.getItem('kalendertodo-todolist-scope');
      if (saved === 'day' || saved === 'multi' || saved === 'range' || saved === 'all') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'day';
  });

  useEffect(() => {
    try {
      localStorage.setItem('kalendertodo-todolist-scope', scopeMode);
    } catch {
      // ignore
    }
  }, [scopeMode]);

  const [sortMode, setSortMode] = useState<SortMode>(() => {
    try {
      const saved = localStorage.getItem(TODO_SORT_STORAGE_KEY);
      if (saved === 'chronological' || saved === 'priority') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'priority';
  });

  useEffect(() => {
    try {
      localStorage.setItem(TODO_SORT_STORAGE_KEY, sortMode);
    } catch {
      // ignore
    }
  }, [sortMode]);

  const [multiDaysCount, setMultiDaysCount] = useState<3 | 7 | 14>(7);
  const [rangeStart, setRangeStart] = useState<string>(selectedDate);
  const [rangeEnd, setRangeEnd] = useState<string>(() => addDays(selectedDate, 6));

  const [starredOnly, setStarredOnly] = useState<boolean>(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TodoPriority>(1);
  const [quickStarred, setQuickStarred] = useState<boolean>(false);
  const [assignRowKey, setAssignRowKey] = useState<string | null>(null);
  const [mobileActionsRowKey, setMobileActionsRowKey] = useState<string | null>(null);
  const [expandedRowKeys, setExpandedRowKeys] = useState<Set<string>>(new Set());
  const [expandedDoneDates, setExpandedDoneDates] = useState<Set<string>>(
    () => new Set()
  );
  const [subtaskInputs, setSubtaskInputs] = useState<Record<string, string>>({});
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [editingTodoTitle, setEditingTodoTitle] = useState<string>('');
  const [recentlyMovedTodoId, setRecentlyMovedTodoId] = useState<string | null>(null);
  const recentTimerRef = useRef<number | null>(null);
  const quickFormRef = useRef<HTMLFormElement | null>(null);
  const quickSavingRef = useRef(false);
  const subtaskSavingRef = useRef<Set<string>>(new Set());
  const titleLongPressRef = useRef<{
    timerId: number;
    startX: number;
    startY: number;
    todoId: string;
  } | null>(null);
  const suppressExpandTodoIdRef = useRef<string | null>(null);

  const commitQuickTodo = useCallback(async () => {
    const trimmed = quickTitle.trim();
    if (!trimmed || quickSavingRef.current) return;
    quickSavingRef.current = true;
    try {
      const targetDate = scopeMode === 'range' ? rangeStart : selectedDate;
      await onQuickAddLooseTodo(
        trimmed,
        targetDate,
        normalizeTodoPriority(quickPriority),
        quickStarred
      );
      setQuickTitle('');
      setQuickPriority(1);
      setQuickStarred(false);
    } finally {
      quickSavingRef.current = false;
    }
  }, [
    quickTitle,
    scopeMode,
    rangeStart,
    selectedDate,
    onQuickAddLooseTodo,
    quickPriority,
    quickStarred,
  ]);

  const commitSubtask = useCallback(
    async (rowKey: string, todoId: string, rawVal?: string) => {
      const val = (rawVal ?? subtaskInputs[rowKey] ?? '').trim();
      if (!val || subtaskSavingRef.current.has(rowKey)) return;
      subtaskSavingRef.current.add(rowKey);
      try {
        await onAddTodoSubtask(todoId, val);
        setSubtaskInputs((prev) => ({
          ...prev,
          [rowKey]: '',
        }));
      } finally {
        subtaskSavingRef.current.delete(rowKey);
      }
    },
    [subtaskInputs, onAddTodoSubtask]
  );

  const commitTodoRename = useCallback(
    async (todo: TodoItem) => {
      const trimmed = editingTodoTitle.trim();
      setEditingTodoId(null);
      if (trimmed && trimmed !== todo.title) {
        await onUpdateTodoFields(todo.id, {title: trimmed});
      }
    },
    [editingTodoTitle, onUpdateTodoFields]
  );
  const markRecentlyMoved = useCallback((todoId: string) => {
    setRecentlyMovedTodoId(todoId);
    if (recentTimerRef.current) window.clearTimeout(recentTimerRef.current);
    recentTimerRef.current = window.setTimeout(() => {
      setRecentlyMovedTodoId((prev) => (prev === todoId ? null : prev));
    }, 1800);
  }, []);

  const clearTitleLongPress = useCallback(() => {
    if (titleLongPressRef.current) {
      window.clearTimeout(titleLongPressRef.current.timerId);
      titleLongPressRef.current = null;
    }
  }, []);

  const startTitleLongPress = useCallback(
    (e: React.PointerEvent, todo: TodoItem) => {
      if (e.button !== 0) return;
      clearTitleLongPress();
      const startX = e.clientX;
      const startY = e.clientY;
      const timerId = window.setTimeout(() => {
        titleLongPressRef.current = null;
        suppressExpandTodoIdRef.current = todo.id;
        window.setTimeout(() => {
          if (suppressExpandTodoIdRef.current === todo.id) {
            suppressExpandTodoIdRef.current = null;
          }
        }, 450);
        try {
          navigator.vibrate?.(15);
        } catch {
          // ignore
        }
        setEditingTodoId(todo.id);
        setEditingTodoTitle(todo.title);
      }, 450);
      titleLongPressRef.current = {timerId, startX, startY, todoId: todo.id};
    },
    [clearTitleLongPress]
  );

  const moveTitleLongPress = useCallback(
    (e: React.PointerEvent) => {
      const active = titleLongPressRef.current;
      if (!active) return;
      if (Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > 8) {
        clearTitleLongPress();
      }
    },
    [clearTitleLongPress]
  );

  useEffect(() => {
    return () => {
      if (recentTimerRef.current) window.clearTimeout(recentTimerRef.current);
      clearTitleLongPress();
    };
  }, [clearTitleLongPress]);

  useEffect(() => {
    if (!assignRowKey && !mobileActionsRowKey) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        assignRowKey &&
        !target.closest('[data-list-popover="true"]') &&
        !target.closest('[data-list-popover-trigger="true"]')
      ) {
        setAssignRowKey(null);
      }
      if (
        mobileActionsRowKey &&
        !target.closest('[data-mobile-settings="true"]') &&
        !target.closest('[data-mobile-settings-trigger="true"]') &&
        !target.closest('[data-list-popover="true"]')
      ) {
        setMobileActionsRowKey(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAssignRowKey(null);
        setMobileActionsRowKey(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [assignRowKey, mobileActionsRowKey]);

  const scopeDates = useMemo<string[]>(() => {
    if (scopeMode === 'day') return [selectedDate];
    if (scopeMode === 'multi') {
      return Array.from({length: multiDaysCount}, (_, i) => addDays(selectedDate, i));
    }
    if (scopeMode === 'range') {
      return buildDateSequence(rangeStart, rangeEnd, 180);
    }
    const dateSet = new Set<string>();
    for (let i = -7; i <= 30; i++) {
      dateSet.add(addDays(todayStr, i));
    }
    for (const ev of events) {
      if (!ev.recurrence_rule) {
        dateSet.add(toLocalDateStr(new Date(ev.start_at)));
      }
    }
    for (const ex of exceptions) {
      if (!ex.is_deleted && ex.override_start_at) {
        dateSet.add(toLocalDateStr(new Date(ex.override_start_at)));
      }
    }
    for (const t of allTodos) {
      if (t.event_id === null && !t.recurrence_rule && t.due_date) {
        dateSet.add(t.due_date);
      }
    }
    return Array.from(dateSet).sort();
  }, [scopeMode, selectedDate, multiDaysCount, rangeStart, rangeEnd, todayStr, events, exceptions, allTodos]);

  const expandedOccurrences = useMemo<EventOccurrence[]>(() => {
    return expandEventsForDates(
      events,
      exceptions,
      categories,
      subEvents,
      allTodos,
      attachments,
      scopeDates
    );
  }, [events, exceptions, categories, subEvents, allTodos, attachments, scopeDates]);

  const occurrencesByDate = useMemo(() => {
    const map = new Map<string, EventOccurrence[]>();
    for (const occ of expandedOccurrences) {
      const list = map.get(occ.displayDate) || [];
      list.push(occ);
      map.set(occ.displayDate, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.startMinutes - b.startMinutes);
    }
    return map;
  }, [expandedOccurrences]);

  const rows = useMemo<UnifiedTodoRow[]>(() => {
    const list: UnifiedTodoRow[] = [];

    for (const d of scopeDates) {
      const dayOccs = occurrencesByDate.get(d) || [];
      for (const occ of dayOccs) {
        const subMap = new Map(occ.subEvents.map((s) => [s.id, s]));
        for (const t of occ.todos) {
          const sub = t.sub_event_id ? subMap.get(t.sub_event_id) : null;
          const subStartMinutes = sub?.start_time ? timeStrToMinutes(sub.start_time) : null;
          const sortMinutes = subStartMinutes !== null ? subStartMinutes : occ.startMinutes;
          list.push({
            rowKey: `${d}::${occ.occurrenceKey}::${t.id}`,
            todo: t,
            dateStr: d,
            occurrenceKey: occ.occurrenceKey,
            sourceLabel: occ.title,
            subLabel: sub ? sub.title : null,
            colorHex: occ.colorHex,
            isLoose: false,
            isRecurringContext: Boolean(occ.isRecurring && !t.due_date),
            sortMinutes,
            timeLabel: minutesToTimeStr(sortMinutes),
          });
        }
      }

      const loose = getLooseTodosForDate(allTodos, d);
      for (const t of loose) {
        list.push({
          rowKey: `${d}::loose::${t.id}`,
          todo: t,
          dateStr: d,
          occurrenceKey: null,
          sourceLabel: 'Tages-To-Do',
          subLabel: null,
          colorHex: '#475569',
          isLoose: true,
          isRecurringContext: Boolean(t.recurrence_rule),
          sortMinutes: null,
          timeLabel: null,
        });
      }
    }

    if (scopeMode === 'all') {
      const undatedLoose = allTodos.filter((t) => t.event_id === null && !t.due_date);
      for (const t of undatedLoose) {
        list.push({
          rowKey: `undated::loose::${t.id}`,
          todo: t,
          dateStr: todayStr,
          occurrenceKey: null,
          sourceLabel: 'Ohne Datum',
          subLabel: null,
          colorHex: '#475569',
          isLoose: true,
          isRecurringContext: Boolean(t.recurrence_rule),
          sortMinutes: null,
          timeLabel: null,
          isUndated: true,
        });
      }
    }

    return list;
  }, [scopeDates, occurrencesByDate, allTodos, scopeMode, todayStr]);

  const getOccurrencesForDate = useCallback(
    (dateStr: string) => {
      const existing = occurrencesByDate.get(dateStr);
      if (existing) return existing;
      return expandEventsForDates(
        events,
        exceptions,
        categories,
        subEvents,
        allTodos,
        attachments,
        [dateStr]
      )
        .filter((o) => o.displayDate === dateStr)
        .sort((a, b) => a.startMinutes - b.startMinutes);
    },
    [
      occurrencesByDate,
      events,
      exceptions,
      categories,
      subEvents,
      allTodos,
      attachments,
    ]
  );

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      if (starredOnly && !row.todo.is_starred) return false;
      return true;
    });
  }, [rows, starredOnly]);

  const doneCount = rows.filter((r) =>
    isTodoCompletedOnDate(completions, r.todo.id, r.dateStr)
  ).length;

  const displayGroups = useMemo(() => {
    const comparePriority = (a: UnifiedTodoRow, b: UnifiedTodoRow) => {
      const p = compareTodosByPriority(a.todo, b.todo);
      if (p !== 0) return p;
      return compareRowsChronological(a, b);
    };

    if (sortMode === 'priority' && scopeMode !== 'day') {
      return [
        {
          groupKey: 'priority-all',
          dateStr: selectedDate,
          isUndated: false,
          showDateHeader: false,
          showRowDateBadge: true,
          items: [...filteredRows].sort(comparePriority),
        },
      ];
    }

    const groups: Array<{
      groupKey: string;
      dateStr: string;
      isUndated: boolean;
      showDateHeader: boolean;
      showRowDateBadge: boolean;
      items: UnifiedTodoRow[];
    }> = [];
    const map = new Map<string, UnifiedTodoRow[]>();
    for (const r of filteredRows) {
      const gKey = r.isUndated ? '__undated__' : r.dateStr;
      const arr = map.get(gKey);
      if (arr) {
        arr.push(r);
      } else {
        const next = [r];
        map.set(gKey, next);
        groups.push({
          groupKey: gKey,
          dateStr: r.dateStr,
          isUndated: Boolean(r.isUndated),
          showDateHeader: scopeMode !== 'day',
          showRowDateBadge: false,
          items: next,
        });
      }
    }
    const sorter =
      sortMode === 'chronological' ? compareRowsChronological : comparePriority;
    for (const g of groups) {
      g.items.sort(sorter);
    }
    return groups;
  }, [filteredRows, sortMode, scopeMode, selectedDate]);

  const headingLabel = useMemo(() => {
    if (scopeMode === 'day') return formatGermanDateFull(selectedDate);
    if (scopeMode === 'multi') {
      const endStr = addDays(selectedDate, multiDaysCount - 1);
      const startD = parseLocalDate(selectedDate);
      const endD = parseLocalDate(endStr);
      const f = new Intl.DateTimeFormat('de-DE', {day: 'numeric', month: 'short'}).format(startD);
      const l = new Intl.DateTimeFormat('de-DE', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(endD);
      return `${multiDaysCount} Tage · ${f} – ${l}`;
    }
    if (scopeMode === 'range') {
      const startD = parseLocalDate(rangeStart);
      const endD = parseLocalDate(rangeEnd >= rangeStart ? rangeEnd : rangeStart);
      const f = new Intl.DateTimeFormat('de-DE', {day: 'numeric', month: 'short'}).format(startD);
      const l = new Intl.DateTimeFormat('de-DE', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(endD);
      return `Zeitraum · ${f} – ${l}`;
    }
    return 'Alle To-Dos';
  }, [scopeMode, selectedDate, multiDaysCount, rangeStart, rangeEnd]);

  const stepAmount = scopeMode === 'multi' ? multiDaysCount : 1;

  const toggleRowExpand = (rowKey: string) => {
    setExpandedRowKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50">
      <div className="mx-auto max-w-3xl px-4 py-6 pb-24 sm:px-6">
        {/* Scope Mode & Status Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                {key: 'day', label: 'Tag'},
                {key: 'multi', label: 'Mehrere Tage'},
                {key: 'range', label: 'Zeitraum'},
                {key: 'all', label: 'Alles'},
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setScopeMode(opt.key);
                  if (opt.key === 'range') {
                    setRangeStart(selectedDate);
                    setRangeEnd(addDays(selectedDate, 6));
                  }
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  scopeMode === opt.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center gap-0.5 rounded-lg bg-slate-200/70 p-1"
              role="group"
              aria-label="Sortierung"
            >
              <button
                type="button"
                onClick={() => setSortMode('chronological')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  sortMode === 'chronological'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Chronologisch
              </button>
              <button
                type="button"
                onClick={() => setSortMode('priority')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  sortMode === 'priority'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nach Priorität
              </button>
            </div>

            <button
              type="button"
              onClick={() => setStarredOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                starredOnly
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="Nur To-Dos mit Stern anzeigen"
            >
              <Star
                className={`h-3.5 w-3.5 ${starredOnly ? 'text-amber-500' : 'text-slate-400'}`}
                fill={starredOnly ? 'currentColor' : 'none'}
              />
              <span>Mit Stern</span>
            </button>
          </div>
        </div>

        {/* Date Stepper / Multi-Day / Custom Range Controls */}
        {scopeMode !== 'all' && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {(scopeMode === 'day' || scopeMode === 'multi') && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectDate(addDays(selectedDate, -stepAmount))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  aria-label="Zurück"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectDate(todayStr)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Heute
                </button>
                <button
                  type="button"
                  onClick={() => onSelectDate(addDays(selectedDate, stepAmount))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  aria-label="Weiter"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            {scopeMode === 'multi' && (
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                {([3, 7, 14] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setMultiDaysCount(n)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      multiDaysCount === n
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {n} Tage
                  </button>
                ))}
              </div>
            )}

            {scopeMode === 'range' && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <span>Von</span>
                  <input
                    type="date"
                    value={rangeStart}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRangeStart(val);
                      if (val && rangeEnd < val) setRangeEnd(val);
                    }}
                    className="font-mono-tabular rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <span>Bis</span>
                  <input
                    type="date"
                    value={rangeEnd}
                    min={rangeStart}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className="font-mono-tabular rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                  />
                </label>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            {headingLabel}
          </h2>
          <span className="font-mono-tabular shrink-0 text-xs font-medium text-slate-500">
            {doneCount} / {rows.length} erledigt
          </span>
        </div>

        {/* Quick Add (Auto-Save) */}
        <form
          ref={quickFormRef}
          className="mt-4 flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            await commitQuickTodo();
          }}
          onBlur={(e) => {
            if (!quickFormRef.current?.contains(e.relatedTarget as Node)) {
              void commitQuickTodo();
            }
          }}
        >
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Neues Tages-To-Do eintragen..."
            className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={() => setQuickStarred((v) => !v)}
            className={`inline-flex items-center justify-center rounded-xl border px-3 py-2.5 text-xs transition-colors ${
              quickStarred
                ? 'border-amber-300 bg-amber-50 text-amber-500'
                : 'border-slate-200 bg-white text-slate-400 hover:text-amber-500'
            }`}
            title={quickStarred ? 'Stern entfernen' : 'Mit Stern markieren'}
            aria-label="Mit Stern markieren"
          >
            <Star
              className="h-4 w-4"
              fill={quickStarred ? 'currentColor' : 'none'}
            />
          </button>
          <button
            type="button"
            onClick={() => setQuickPriority((prev) => nextTodoPriority(prev))}
            className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
              getPriorityMeta(quickPriority).className
            }`}
            title="Priorität durch Klick wechseln (Niedrig → Mittel → Hoch)"
            aria-label="Priorität wechseln"
          >
            {getPriorityMeta(quickPriority).shortLabel}
          </button>
        </form>

        {/* Checklist */}
        <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {filteredRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              {rows.length === 0
                ? 'Für den gewählten Zeitraum stehen keine To-Dos an.'
                : 'Keine To-Dos passend zum gewählten Filter.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {displayGroups.map((group) => {
                const isDoneExpanded = expandedDoneDates.has(group.groupKey);

                const openRows = group.items.filter(
                  (r) => !isTodoCompletedOnDate(completions, r.todo.id, r.dateStr)
                );
                const doneRows = group.items.filter((r) =>
                  isTodoCompletedOnDate(completions, r.todo.id, r.dateStr)
                );

                const renderTodoRow = (row: UnifiedTodoRow) => {
                  const done = isTodoCompletedOnDate(
                    completions,
                    row.todo.id,
                    row.dateStr
                  );
                  const isAssignOpen = assignRowKey === row.rowKey;
                  const isExpanded = expandedRowKeys.has(row.rowKey);
                  const subtasks = row.todo.subtasks || [];
                  const doneSubCount = subtasks.filter((st) =>
                    isSubtaskCompletedOnDate(st, row.dateStr, row.isRecurringContext)
                  ).length;
                  const prioMeta = getPriorityMeta(row.todo.priority);

                  const isRecent = recentlyMovedTodoId === row.todo.id;

                  return (
                    <motion.div
                      layout
                      transition={{type: 'spring', stiffness: 420, damping: 32}}
                      key={row.rowKey}
                      className={`relative px-4 py-3 transition-colors hover:bg-slate-50/80 ${
                        isRecent ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500' : ''
                      }`}
                    >
                      <div className="flex min-h-[44px] flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2.5">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
                          <button
                            type="button"
                            onClick={() => onToggleTodo(row.todo.id, row.dateStr)}
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors sm:mt-0 ${
                              done
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                            aria-label="Abhaken"
                          >
                            {done && <Check className="h-3.5 w-3.5" />}
                          </button>

                          <span
                            className="mt-1.5 h-3 w-3 shrink-0 rounded-full sm:mt-0"
                            style={{backgroundColor: row.colorHex}}
                          />

                          {/* Clicking text opens/collapses subtasks; long-press or double-click renames */}
                          {editingTodoId === row.todo.id ? (
                            <div className="min-w-0 flex-1">
                              <input
                                type="text"
                                autoFocus
                                value={editingTodoTitle}
                                onChange={(e) => setEditingTodoTitle(e.target.value)}
                                onBlur={() => void commitTodoRename(row.todo)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void commitTodoRename(row.todo);
                                  } else if (e.key === 'Escape') {
                                    setEditingTodoId(null);
                                  }
                                }}
                                className="w-full rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-sm font-medium text-slate-900 outline-none ring-2 ring-blue-100"
                              />
                            </div>
                          ) : (
                            <div
                              onClick={() => {
                                if (suppressExpandTodoIdRef.current === row.todo.id) {
                                  suppressExpandTodoIdRef.current = null;
                                  return;
                                }
                                toggleRowExpand(row.rowKey);
                              }}
                              onPointerDown={(e) => startTitleLongPress(e, row.todo)}
                              onPointerMove={moveTitleLongPress}
                              onPointerUp={clearTitleLongPress}
                              onPointerCancel={clearTitleLongPress}
                              onContextMenu={(e) => {
                                if (suppressExpandTodoIdRef.current === row.todo.id) {
                                  e.preventDefault();
                                }
                              }}
                              className="min-w-0 flex-1 cursor-pointer select-none text-left sm:select-auto"
                              title="Klicken für Unteraufgaben · Gedrückt halten oder Doppelklick zum Umbenennen"
                            >
                              <div className="flex items-start gap-1.5 sm:items-center">
                                <span
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    setEditingTodoId(row.todo.id);
                                    setEditingTodoTitle(row.todo.title);
                                  }}
                                  className={`min-w-0 flex-1 break-words text-sm font-medium leading-snug sm:flex-initial ${
                                    done ? 'text-slate-400 line-through' : 'text-slate-900'
                                  }`}
                                >
                                  {row.todo.title}
                                </span>
                                {isExpanded ? (
                                  <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 sm:mt-0" />
                                ) : (
                                  <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 sm:mt-0" />
                                )}
                              </div>

                              <div className="mt-1 flex items-end justify-between gap-2 sm:mt-0.5">
                                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
                                  {group.showRowDateBadge && (
                                    <>
                                      <span className="font-medium text-slate-700">
                                        {row.isUndated
                                          ? 'Ohne Datum'
                                          : `${formatWeekdayShort(row.dateStr)}, ${formatDayNumber(
                                              row.dateStr
                                            )}. ${new Intl.DateTimeFormat('de-DE', {
                                              month: 'short',
                                            }).format(parseLocalDate(row.dateStr))}`}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  {row.timeLabel && (
                                    <>
                                      <span className="font-mono-tabular font-medium text-slate-600">
                                        {row.timeLabel}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span className="break-words sm:truncate">{row.sourceLabel}</span>
                                  {row.subLabel && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="break-words sm:truncate">{row.subLabel}</span>
                                    </>
                                  )}
                                  {prioMeta.shortLabel && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-slate-700">
                                        Priorität: {prioMeta.shortLabel}
                                      </span>
                                    </>
                                  )}
                                  {subtasks.length > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono-tabular inline-flex items-center gap-1 font-semibold text-slate-700">
                                        <ListChecks className="h-3.5 w-3.5 text-slate-400" />
                                        {doneSubCount} von {subtasks.length} abgeschlossen
                                      </span>
                                    </>
                                  )}
                                  {row.todo.recurrence_rule && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-1 text-blue-600">
                                        <Repeat className="h-3 w-3" />
                                        Wiederholend
                                      </span>
                                    </>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  data-mobile-settings-trigger="true"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMobileActionsRowKey((prev) =>
                                      prev === row.rowKey ? null : row.rowKey
                                    );
                                  }}
                                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors sm:hidden ${
                                    mobileActionsRowKey === row.rowKey
                                      ? 'border-slate-900 bg-slate-900 text-white'
                                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                                  }`}
                                  title="Aktionen öffnen"
                                  aria-label="To-Do Optionen"
                                  aria-expanded={mobileActionsRowKey === row.rowKey}
                                >
                                  <Settings className="h-3.5 w-3.5" />
                                  <span>Settings</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Desktop Action Buttons (unchanged layout on >= sm) */}
                        <div className="hidden shrink-0 items-center gap-1 sm:flex">
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateTodoFields(row.todo.id, {
                                is_starred: !row.todo.is_starred,
                              })
                            }
                            className={`rounded-lg p-1.5 transition-colors ${
                              row.todo.is_starred
                                ? 'text-amber-500 hover:bg-amber-50'
                                : 'text-slate-300 hover:bg-slate-200/70 hover:text-amber-500'
                            }`}
                            title={
                              row.todo.is_starred
                                ? 'Stern entfernen'
                                : 'Mit Stern markieren'
                            }
                            aria-label="Stern umschalten"
                          >
                            <Star
                              className="h-4 w-4"
                              fill={row.todo.is_starred ? 'currentColor' : 'none'}
                            />
                          </button>

                          {row.isLoose && (
                            <button
                              type="button"
                              onClick={() =>
                                void onUpdateTodoFields(row.todo.id, {
                                  is_birthday: !row.todo.is_birthday,
                                })
                              }
                              className={`rounded-lg p-1.5 transition-colors ${
                                row.todo.is_birthday
                                  ? 'bg-rose-50 text-rose-500 hover:bg-rose-100'
                                  : 'text-slate-300 hover:bg-slate-200/70 hover:text-rose-500'
                              }`}
                              title={
                                row.todo.is_birthday
                                  ? 'Geburtstag entfernen'
                                  : 'Als Geburtstag markieren'
                              }
                              aria-label="Als Geburtstag markieren"
                            >
                              <Cake className="h-4 w-4" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              markRecentlyMoved(row.todo.id);
                              void onUpdateTodoFields(row.todo.id, {
                                priority: nextTodoPriority(row.todo.priority),
                              });
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${prioMeta.className}`}
                            title="Priorität wechseln (Niedrig → Mittel → Hoch)"
                            aria-label="Priorität ändern"
                          >
                            {prioMeta.shortLabel}
                          </button>

                          {row.isLoose && onOpenLooseTodoRecurrence && (
                            <button
                              type="button"
                              onClick={() => onOpenLooseTodoRecurrence(row.todo)}
                              className={`rounded-lg p-2 transition-colors ${
                                row.todo.recurrence_rule
                                  ? 'text-blue-600 hover:bg-blue-50'
                                  : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-800'
                              }`}
                              title="Wiederholung bearbeiten"
                              aria-label="Wiederholung bearbeiten"
                            >
                              <Repeat className="h-4 w-4" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              onOpenDay(
                                row.dateStr,
                                row.occurrenceKey || undefined,
                                row.isLoose ? row.todo.id : undefined
                              )
                            }
                            className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800"
                            title={
                              row.occurrenceKey
                                ? 'Zur Tagesansicht mit Termin im Fokus'
                                : 'Zur Tagesansicht'
                            }
                            aria-label="In Tagesansicht öffnen"
                          >
                            <CalendarDays className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            data-list-popover-trigger="true"
                            onClick={() =>
                              setAssignRowKey((prev) =>
                                prev === row.rowKey ? null : row.rowKey
                              )
                            }
                            className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800"
                            title="Termin oder Untertermin zuweisen"
                            aria-label="Zuweisen"
                          >
                            <ArrowRightLeft className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => void onDeleteTodo(row.todo.id)}
                            className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            title="To-Do löschen"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Mobile-only Settings Tab Panel (all action buttons) */}
                      {mobileActionsRowKey === row.rowKey && (
                        <div
                          data-mobile-settings="true"
                          onClick={(e) => e.stopPropagation()}
                          className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/90 p-2 sm:hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateTodoFields(row.todo.id, {
                                is_starred: !row.todo.is_starred,
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                              row.todo.is_starred
                                ? 'border-amber-300 bg-amber-50 text-amber-700'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <Star
                              className="h-3.5 w-3.5"
                              fill={row.todo.is_starred ? 'currentColor' : 'none'}
                            />
                            <span>Stern</span>
                          </button>

                          {row.isLoose && (
                            <button
                              type="button"
                              onClick={() =>
                                void onUpdateTodoFields(row.todo.id, {
                                  is_birthday: !row.todo.is_birthday,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                                row.todo.is_birthday
                                  ? 'border-rose-300 bg-rose-50 text-rose-600'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <Cake className="h-3.5 w-3.5" />
                              <span>Geburtstag</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              markRecentlyMoved(row.todo.id);
                              void onUpdateTodoFields(row.todo.id, {
                                priority: nextTodoPriority(row.todo.priority),
                              });
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${prioMeta.className}`}
                          >
                            <span>Prio: {prioMeta.shortLabel}</span>
                          </button>

                          {row.isLoose && onOpenLooseTodoRecurrence && (
                            <button
                              type="button"
                              onClick={() => {
                                setMobileActionsRowKey(null);
                                onOpenLooseTodoRecurrence(row.todo);
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                                row.todo.recurrence_rule
                                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <Repeat className="h-3.5 w-3.5" />
                              <span>Wiederholen</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setMobileActionsRowKey(null);
                              onOpenDay(
                                row.dateStr,
                                row.occurrenceKey || undefined,
                                row.isLoose ? row.todo.id : undefined
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <CalendarDays className="h-3.5 w-3.5" />
                            <span>Tag</span>
                          </button>

                          <button
                            type="button"
                            data-list-popover-trigger="true"
                            onClick={() => {
                              setMobileActionsRowKey(null);
                              setAssignRowKey((prev) =>
                                prev === row.rowKey ? null : row.rowKey
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            <span>Zuweisen</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMobileActionsRowKey(null);
                              setEditingTodoId(row.todo.id);
                              setEditingTodoTitle(row.todo.title);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Umbenennen</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMobileActionsRowKey(null);
                              void onDeleteTodo(row.todo.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-xs font-medium text-red-600 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Löschen</span>
                          </button>
                        </div>
                      )}

                      {/* Expandable Subtasks */}
                      {isExpanded && (
                        <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2.5 pl-8">
                          {subtasks.map((st) => {
                            const stDone = isSubtaskCompletedOnDate(
                              st,
                              row.dateStr,
                              row.isRecurringContext
                            );
                            return (
                              <div
                                key={st.id}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onToggleTodoSubtask(
                                      row.todo.id,
                                      st.id,
                                      row.dateStr,
                                      row.isRecurringContext
                                    )
                                  }
                                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                >
                                  <span
                                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                      stDone
                                        ? 'border-blue-600 bg-blue-600 text-white'
                                        : 'border-slate-300 bg-white'
                                    }`}
                                  >
                                    {stDone && <Check className="h-3 w-3 stroke-[3]" />}
                                  </span>
                                  <span
                                    className={`truncate ${
                                      stDone
                                        ? 'text-slate-400 line-through'
                                        : 'text-slate-800'
                                    }`}
                                  >
                                    {st.title}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onDeleteTodoSubtask(row.todo.id, st.id)
                                  }
                                  className="rounded p-1 text-slate-400 hover:text-red-600"
                                  aria-label="Unteraufgabe entfernen"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            );
                          })}

                          <form
                            className="flex items-center gap-2 pt-1"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              await commitSubtask(row.rowKey, row.todo.id);
                            }}
                          >
                            <input
                              type="text"
                              value={subtaskInputs[row.rowKey] || ''}
                              onChange={(e) =>
                                setSubtaskInputs((prev) => ({
                                  ...prev,
                                  [row.rowKey]: e.target.value,
                                }))
                              }
                              onBlur={(e) => {
                                void commitSubtask(row.rowKey, row.todo.id, e.target.value);
                              }}
                              placeholder="Neue Unteraufgabe (Enter oder wegklicken)..."
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                            />
                          </form>
                        </div>
                      )}

                      {/* Target Picker Popover */}
                      {isAssignOpen && (
                        <TodoMovePopover
                          todo={row.todo}
                          defaultDate={row.dateStr}
                          getOccurrencesForDate={getOccurrencesForDate}
                          onSelectTarget={(evId, subId, targetDate) =>
                            onReassignTodo(row.todo.id, evId, subId, targetDate)
                          }
                          onClose={() => setAssignRowKey(null)}
                          popoverDataAttr="list"
                        />
                      )}
                    </motion.div>
                  );
                };

                return (
                  <div key={group.groupKey} className="divide-y divide-slate-100">
                    {group.showDateHeader && (
                      <div className="flex items-center justify-between bg-slate-50/90 px-4 py-2 text-xs font-semibold text-slate-600">
                        <span>
                          {group.isUndated ? (
                            'Ohne Datum'
                          ) : (
                            <>
                              {formatWeekdayShort(group.dateStr)}, {formatDayNumber(group.dateStr)}.{' '}
                              {new Intl.DateTimeFormat('de-DE', {
                                month: 'long',
                                year: 'numeric',
                              }).format(parseLocalDate(group.dateStr))}
                            </>
                          )}
                        </span>
                        <span className="font-mono-tabular text-[11px] font-medium text-slate-400">
                          {group.items.length}
                        </span>
                      </div>
                    )}

                    {openRows.map(renderTodoRow)}

                    {doneRows.length > 0 && (
                      <div className="bg-slate-50/60">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDoneDates((prev) => {
                              const next = new Set(prev);
                              if (next.has(group.groupKey)) next.delete(group.groupKey);
                              else next.add(group.groupKey);
                              return next;
                            })
                          }
                          className="flex w-full items-center justify-between px-4 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100/80 hover:text-slate-700"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {isDoneExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            Erledigte To-Dos ({doneRows.length})
                          </span>
                        </button>
                        {isDoneExpanded && (
                          <div className="divide-y divide-slate-100 border-t border-slate-100 bg-white">
                            {doneRows.map(renderTodoRow)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
