import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {motion} from 'motion/react';
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Cake,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  GripHorizontal,
  GripVertical,
  Link2,
  ListChecks,
  ListPlus,
  ListTodo,
  Palette,
  Paperclip,
  Plus,
  Repeat,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import type {
  AttachmentItem,
  CalendarEvent,
  Category,
  EventOccurrence,
  TodoCompletion,
  TodoItem,
  TodoPriority,
  TodoSubtask,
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
import {
  compareTodosByPriority,
  computeArrowMoveWithPriority,
  computeDropReorderWithPriority,
  computeTabPacking,
  getLooseTodosForDate,
  getPriorityMeta,
  isSubtaskCompletedOnDate,
  isTodoCompletedOnDate,
  nextTodoPriority,
  normalizeTodoPriority,
} from '../utils/recurrence';
import {ClockTimePicker} from './ClockTimePicker';
import {ColorWheel} from './ColorWheel';
import {TodoMovePopover} from './TodoMovePopover';

interface DayViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  focusedOccurrenceKey: string | null;
  onFocusOccurrence: (key: string | null) => void;
  highlightedLooseTodoId?: string | null;
  onClearHighlightedLooseTodo?: () => void;
  occurrences: EventOccurrence[];
  categories: Category[];
  allTodos: TodoItem[];
  completions: TodoCompletion[];
  onCreateEventAt: (dateStr: string, startTime: string, endTime: string) => void;
  onUpdateEventDetails: (
    occ: EventOccurrence,
    patch: {
      title?: string;
      category_id?: string | null;
      custom_color?: string | null;
    }
  ) => Promise<void>;
  onOpenEventAttachments: (occ: EventOccurrence) => void;
  onOpenEventRecurrence: (occ: EventOccurrence) => void;
  onRequestDeleteEvent: (occ: EventOccurrence) => void;
  onCreateSubEvent: (
    eventId: string,
    title: string,
    startTime?: string,
    endTime?: string
  ) => Promise<void>;
  onUpdateSubEvent?: (
    subEventId: string,
    patch: {title?: string; start_time?: string | null; end_time?: string | null}
  ) => Promise<void>;
  onMoveOrResize: (
    event: CalendarEvent,
    originalDate: string,
    newStartIso: string,
    newEndIso: string
  ) => void;
  onToggleTodo: (todoId: string, dateStr: string) => void;
  onQuickAddLooseTodo: (title: string, dateStr: string) => Promise<void>;
  onCreateEventTodo: (
    eventId: string,
    subEventId: string | null,
    title: string
  ) => Promise<void>;
  onReassignTodo: (
    todoId: string,
    targetEventId: string | null,
    targetSubEventId: string | null,
    fallbackDueDate?: string
  ) => Promise<void>;
  onReorderEventTodos: (
    orderedTodoIds: string[],
    priorityUpdates?: Record<string, TodoPriority>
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
  onOpenLooseTodoRecurrence: (todo: TodoItem) => void;
  onOpenAttachment: (att: AttachmentItem) => void;
  getOccurrencesForDate?: (dateStr: string) => EventOccurrence[];
  darkMode?: boolean;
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

type DropTarget =
  | {type: 'event'; occurrenceKey: string; eventId: string}
  | {type: 'sub'; occurrenceKey: string; eventId: string; subEventId: string}
  | {type: 'loose'}
  | {
      type: 'todoReorder';
      targetTodoId: string;
      eventId: string;
      position: 'before' | 'after';
    };

const DAY_HOUR_HEIGHT_KEY = 'kalendertodo-day-hour-height';

export const DayView: React.FC<DayViewProps> = ({
  selectedDate,
  onSelectDate,
  focusedOccurrenceKey,
  onFocusOccurrence,
  highlightedLooseTodoId,
  onClearHighlightedLooseTodo,
  occurrences,
  categories,
  allTodos,
  completions,
  onCreateEventAt,
  onUpdateEventDetails,
  onOpenEventAttachments,
  onOpenEventRecurrence,
  onRequestDeleteEvent,
  onCreateSubEvent,
  onUpdateSubEvent,
  onMoveOrResize,
  onToggleTodo,
  onQuickAddLooseTodo,
  onCreateEventTodo,
  onReassignTodo,
  onReorderEventTodos,
  onUpdateTodoFields,
  onToggleTodoSubtask,
  onAddTodoSubtask,
  onDeleteTodoSubtask,
  onDeleteTodo,
  onOpenLooseTodoRecurrence,
  onOpenAttachment,
  getOccurrencesForDate,
  darkMode = false,
}) => {
  const [nowTime, setNowTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const refreshNow = () => setNowTime(new Date());
    const intervalId = window.setInterval(refreshNow, 30_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const todayStr = toLocalDateStr(nowTime);
  const nowMinutes = nowTime.getHours() * 60 + nowTime.getMinutes();
  const looseTodos = useMemo(
    () => getLooseTodosForDate(allTodos, selectedDate),
    [allTodos, selectedDate]
  );
  const birthdayTodos = useMemo(
    () => looseTodos.filter((t) => Boolean(t.is_birthday)),
    [looseTodos]
  );

  const dayOccurrences = useMemo(
    () =>
      occurrences
        .filter((o) => o.displayDate === selectedDate)
        .sort((a, b) => a.startMinutes - b.startMinutes),
    [occurrences, selectedDate]
  );

  const [hourHeight, setHourHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(DAY_HOUR_HEIGHT_KEY));
      if (Number.isFinite(saved) && saved >= 32 && saved <= 160) return saved;
    } catch {
      // ignore
    }
    return HOUR_HEIGHT_DAY;
  });

  useEffect(() => {
    try {
      localStorage.setItem(DAY_HOUR_HEIGHT_KEY, String(hourHeight));
    } catch {
      // ignore
    }
  }, [hourHeight]);

  const [collapsedItemIds, setCollapsedItemIds] = useState<Set<string>>(new Set());
  const [expandedTodoIds, setExpandedTodoIds] = useState<Set<string>>(new Set());
  const [expandedDoneEventKeys, setExpandedDoneEventKeys] = useState<Set<string>>(
    new Set()
  );
  const [subtaskInputs, setSubtaskInputs] = useState<Record<string, string>>({});

  const [mobileOverlayOccKey, setMobileOverlayOccKey] = useState<string | null>(null);
  const [mobileQuickTitle, setMobileQuickTitle] = useState('');
  const [mobileQuickSubId, setMobileQuickSubId] = useState('');

  const [inlineNewTodo, setInlineNewTodo] = useState<{
    occurrenceKey: string;
    subEventId: string;
    title: string;
  } | null>(null);
  const [inlineNewSub, setInlineNewSub] = useState<{
    occurrenceKey: string;
    title: string;
    startTime: string;
    endTime: string;
  } | null>(null);

  const inlineSubPopoverDrag = useDraggableFloating(inlineNewSub?.occurrenceKey ?? null);
  const mobileOverlayDrag = useDraggableFloating(mobileOverlayOccKey);

  // Inline event editing (dissolved EventModal)
  const [editingTitleOccKey, setEditingTitleOccKey] = useState<string | null>(null);
  const [editingTitleVal, setEditingTitleVal] = useState('');
  const [editingTimeOccKey, setEditingTimeOccKey] = useState<string | null>(null);
  const [editingStartVal, setEditingStartVal] = useState('');
  const [editingEndVal, setEditingEndVal] = useState('');
  const [editingCatOccKey, setEditingCatOccKey] = useState<string | null>(null);
  const [showInlineColorWheel, setShowInlineColorWheel] = useState(false);
  const [settingsMenuOccKey, setSettingsMenuOccKey] = useState<string | null>(null);

  // Inline To-Do & Sub-Event rename / edit state
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [editingTodoTitle, setEditingTodoTitle] = useState('');
  const [editingSubEventId, setEditingSubEventId] = useState<string | null>(null);
  const [editingSubEventTitle, setEditingSubEventTitle] = useState('');
  const [editingSubEventTimeId, setEditingSubEventTimeId] = useState<string | null>(null);

  const [recentlyMovedTodoId, setRecentlyMovedTodoId] = useState<string | null>(null);
  const recentMoveTimerRef = useRef<number | null>(null);
  const looseTodoRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const markRecentlyMoved = useCallback((todoId: string) => {
    setRecentlyMovedTodoId(todoId);
    if (recentMoveTimerRef.current) {
      window.clearTimeout(recentMoveTimerRef.current);
    }
    recentMoveTimerRef.current = window.setTimeout(() => {
      setRecentlyMovedTodoId((prev) => (prev === todoId ? null : prev));
    }, 1800);
  }, []);

  const suppressNextEventClickRef = useRef(false);
  const suppressEventClickTimerRef = useRef<number | null>(null);
  const mobileBackdropDownRef = useRef(false);
  const dismissTapRef = useRef<{x: number; y: number; timerId: number} | null>(null);
  const todoTitleLongPressRef = useRef<{
    timerId: number;
    startX: number;
    startY: number;
    todoId: string;
  } | null>(null);
  const suppressTodoExpandIdRef = useRef<string | null>(null);

  const clearTodoTitleLongPress = useCallback(() => {
    if (todoTitleLongPressRef.current) {
      window.clearTimeout(todoTitleLongPressRef.current.timerId);
      todoTitleLongPressRef.current = null;
    }
  }, []);

  const startTodoTitleLongPress = useCallback(
    (e: React.PointerEvent, todo: TodoItem) => {
      if (e.button !== 0) return;
      clearTodoTitleLongPress();
      const startX = e.clientX;
      const startY = e.clientY;
      const timerId = window.setTimeout(() => {
        todoTitleLongPressRef.current = null;
        suppressTodoExpandIdRef.current = todo.id;
        window.setTimeout(() => {
          if (suppressTodoExpandIdRef.current === todo.id) {
            suppressTodoExpandIdRef.current = null;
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
      todoTitleLongPressRef.current = {timerId, startX, startY, todoId: todo.id};
    },
    [clearTodoTitleLongPress]
  );

  const moveTodoTitleLongPress = useCallback(
    (e: React.PointerEvent) => {
      const active = todoTitleLongPressRef.current;
      if (!active) return;
      if (Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > 8) {
        clearTodoTitleLongPress();
      }
    },
    [clearTodoTitleLongPress]
  );

  const triggerSuppressEventClick = useCallback(() => {
    suppressNextEventClickRef.current = true;
    if (suppressEventClickTimerRef.current) {
      window.clearTimeout(suppressEventClickTimerRef.current);
    }
    suppressEventClickTimerRef.current = window.setTimeout(() => {
      suppressNextEventClickRef.current = false;
      suppressEventClickTimerRef.current = null;
    }, 180);
  }, []);

  useEffect(() => {
    const handleDocClickCapture = (e: MouseEvent) => {
      const d = dismissTapRef.current;
      if (!d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 28) {
        e.preventDefault();
        e.stopPropagation();
      }
      window.clearTimeout(d.timerId);
      dismissTapRef.current = null;
    };
    const handleDocPointerMoveCancelDismiss = (e: PointerEvent) => {
      const d = dismissTapRef.current;
      if (!d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) {
        window.clearTimeout(d.timerId);
        dismissTapRef.current = null;
      }
    };
    document.addEventListener('click', handleDocClickCapture, true);
    document.addEventListener('pointermove', handleDocPointerMoveCancelDismiss, true);
    return () => {
      document.removeEventListener('click', handleDocClickCapture, true);
      document.removeEventListener('pointermove', handleDocPointerMoveCancelDismiss, true);
      if (recentMoveTimerRef.current) window.clearTimeout(recentMoveTimerRef.current);
      if (suppressEventClickTimerRef.current) {
        window.clearTimeout(suppressEventClickTimerRef.current);
      }
      if (dismissTapRef.current) {
        window.clearTimeout(dismissTapRef.current.timerId);
        dismissTapRef.current = null;
      }
      clearTodoTitleLongPress();
    };
  }, [clearTodoTitleLongPress]);

  useEffect(() => {
    if (!highlightedLooseTodoId) return;
    const raf = requestAnimationFrame(() => {
      const el = looseTodoRefs.current.get(highlightedLooseTodoId);
      el?.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'smooth'});
    });
    const timer = window.setTimeout(() => {
      onClearHighlightedLooseTodo?.();
    }, 1900);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [highlightedLooseTodoId, onClearHighlightedLooseTodo]);

  const [assignPopoverTodoId, setAssignPopoverTodoId] = useState<string | null>(null);
  const [draggingTodoId, setDraggingTodoId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const [looseInput, setLooseInput] = useState('');
  const [isSplitLayout, setIsSplitLayout] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const wide = window.innerWidth >= 768;
    const landscapeMobile =
      window.innerWidth > window.innerHeight && window.innerWidth >= 560;
    return wide || landscapeMobile;
  });

  const [createDrag, setCreateDrag] = useState<{
    startMinutes: number;
    currentMinutes: number;
  } | null>(null);
  const [moveDrag, setMoveDrag] = useState<{
    occ: EventOccurrence;
    startClientX: number;
    startClientY: number;
    durationMinutes: number;
    offsetMinutes: number;
    currentStartMinutes: number;
    hasMoved: boolean;
  } | null>(null);
  const [resizeDrag, setResizeDrag] = useState<{
    occ: EventOccurrence;
    endMinutes: number;
  } | null>(null);
  const [rulerZoom, setRulerZoom] = useState<{
    startClientY: number;
    startHourHeight: number;
    anchorHour: number;
    pointerOffsetInScroller: number;
  } | null>(null);

  const pendingCreateRef = useRef<{
    startClientX: number;
    startClientY: number;
    startMinutes: number;
    pointerType: string;
    timerId: number;
    activated: boolean;
  } | null>(null);
  const pendingTouchMoveRef = useRef<{
    occ: EventOccurrence;
    startClientX: number;
    startClientY: number;
    durationMinutes: number;
    offsetMinutes: number;
    timerId: number;
    activated: boolean;
  } | null>(null);
  const pendingTouchResizeRef = useRef<{
    occ: EventOccurrence;
    startClientX: number;
    startClientY: number;
    timerId: number;
    activated: boolean;
  } | null>(null);
  const createActiveRef = useRef(false);
  const moveActiveRef = useRef(false);
  const resizeActiveRef = useRef(false);
  const createDragRef = useRef<{startMinutes: number; currentMinutes: number} | null>(null);
  createDragRef.current = createDrag;
  const moveDragRef = useRef(moveDrag);
  moveDragRef.current = moveDrag;
  const resizeDragRef = useRef(resizeDrag);
  resizeDragRef.current = resizeDrag;

  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const timelineLeftRef = useRef<HTMLDivElement | null>(null);
  const rightColumnRef = useRef<HTMLDivElement | null>(null);
  const splitCanvasRef = useRef<HTMLDivElement | null>(null);
  const anchorRefs = useRef<Map<string, HTMLElement>>(new Map());
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const groupRefs = useRef<Map<string, HTMLElement>>(new Map());
  const manualRightScrollUntilRef = useRef<number>(0);
  const [lines, setLines] = useState<ConnectorLine[]>([]);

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

  const initialScrollDayRef = useRef<string | null>(null);
  const lastFocusedScrollKeyRef = useRef<string | null>(null);

  const inlineNewTodoRef = useRef(inlineNewTodo);
  inlineNewTodoRef.current = inlineNewTodo;
  const inlineNewSubRef = useRef(inlineNewSub);
  inlineNewSubRef.current = inlineNewSub;
  const editingTimeRef = useRef({
    occKey: editingTimeOccKey,
    startVal: editingStartVal,
    endVal: editingEndVal,
  });
  editingTimeRef.current = {
    occKey: editingTimeOccKey,
    startVal: editingStartVal,
    endVal: editingEndVal,
  };
  const looseSavingRef = useRef(false);
  const mobileQuickSavingRef = useRef(false);

  const flushInlineDrafts = useCallback(() => {
    const todoDraft = inlineNewTodoRef.current;
    if (todoDraft) {
      inlineNewTodoRef.current = null;
      setInlineNewTodo(null);
      const occ = dayOccurrences.find((o) => o.occurrenceKey === todoDraft.occurrenceKey);
      if (occ && todoDraft.title.trim()) {
        void onCreateEventTodo(
          occ.event.id,
          todoDraft.subEventId || null,
          todoDraft.title.trim()
        );
      }
    }

    const subDraft = inlineNewSubRef.current;
    if (subDraft) {
      inlineNewSubRef.current = null;
      setInlineNewSub(null);
      const occ = dayOccurrences.find((o) => o.occurrenceKey === subDraft.occurrenceKey);
      const hasAnyInput = Boolean(
        subDraft.title.trim() || subDraft.startTime.trim() || subDraft.endTime.trim()
      );
      if (occ && hasAnyInput) {
        void onCreateSubEvent(
          occ.event.id,
          subDraft.title.trim() || 'Untertermin',
          subDraft.startTime || undefined,
          subDraft.endTime || undefined
        );
      }
    }

    const timeDraft = editingTimeRef.current;
    if (timeDraft.occKey) {
      const occ = dayOccurrences.find((o) => o.occurrenceKey === timeDraft.occKey);
      setEditingTimeOccKey(null);
      if (
        occ &&
        timeDraft.startVal &&
        timeDraft.endVal &&
        timeDraft.endVal > timeDraft.startVal
      ) {
        const oldStartStr = minutesToTimeStr(occ.startMinutes);
        const oldEndStr =
          minutesToTimeStr(occ.endMinutes) === '24:00'
            ? '23:59'
            : minutesToTimeStr(occ.endMinutes);
        if (timeDraft.startVal !== oldStartStr || timeDraft.endVal !== oldEndStr) {
          onMoveOrResize(
            occ.event,
            occ.originalDate,
            dateAndTimeToIso(occ.displayDate, timeDraft.startVal),
            dateAndTimeToIso(occ.displayDate, timeDraft.endVal)
          );
        }
      }
    }
  }, [dayOccurrences, onCreateEventTodo, onCreateSubEvent, onMoveOrResize]);

  // Close all inline popovers & mobile overlay on click-outside / Escape (auto-saving non-empty drafts)
  useEffect(() => {
    const hasOpen = Boolean(
      inlineNewTodo ||
        inlineNewSub ||
        editingTimeOccKey ||
        editingCatOccKey ||
        editingSubEventTimeId ||
        assignPopoverTodoId ||
        settingsMenuOccKey ||
        mobileOverlayOccKey
    );
    if (!hasOpen) return;

    const handleDocPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('[data-day-popover="true"]') ||
        target.closest('[data-day-popover-trigger="true"]') ||
        target.closest('[data-clock-popover="true"]')
      ) {
        return;
      }

      if (
        inlineNewTodo ||
        inlineNewSub ||
        editingTimeOccKey ||
        editingCatOccKey ||
        editingSubEventTimeId ||
        assignPopoverTodoId ||
        settingsMenuOccKey
      ) {
        if (dismissTapRef.current) {
          window.clearTimeout(dismissTapRef.current.timerId);
        }
        const timerId = window.setTimeout(() => {
          dismissTapRef.current = null;
        }, 500);
        dismissTapRef.current = {x: e.clientX, y: e.clientY, timerId};
        triggerSuppressEventClick();
      }

      if (pendingCreateRef.current) {
        window.clearTimeout(pendingCreateRef.current.timerId);
        pendingCreateRef.current = null;
      }
      if (pendingTouchMoveRef.current) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
      }
      if (pendingTouchResizeRef.current) {
        window.clearTimeout(pendingTouchResizeRef.current.timerId);
        pendingTouchResizeRef.current = null;
      }

      flushInlineDrafts();
      setEditingCatOccKey(null);
      setEditingSubEventTimeId(null);
      setShowInlineColorWheel(false);
      setAssignPopoverTodoId(null);
      setSettingsMenuOccKey(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        inlineNewTodoRef.current = null;
        inlineNewSubRef.current = null;
        setInlineNewTodo(null);
        setInlineNewSub(null);
        setEditingTitleOccKey(null);
        setEditingTimeOccKey(null);
        setEditingCatOccKey(null);
        setEditingSubEventId(null);
        setEditingSubEventTimeId(null);
        setEditingTodoId(null);
        setShowInlineColorWheel(false);
        setAssignPopoverTodoId(null);
        setSettingsMenuOccKey(null);
        setMobileOverlayOccKey(null);
      }
    };

    document.addEventListener('pointerdown', handleDocPointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleDocPointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    inlineNewTodo,
    inlineNewSub,
    editingTimeOccKey,
    editingCatOccKey,
    editingSubEventTimeId,
    assignPopoverTodoId,
    settingsMenuOccKey,
    mobileOverlayOccKey,
    flushInlineDrafts,
    triggerSuppressEventClick,
  ]);

  const effectiveFocusedOccurrenceKey = useMemo(() => {
    if (!focusedOccurrenceKey) return null;
    return dayOccurrences.some((o) => o.occurrenceKey === focusedOccurrenceKey)
      ? focusedOccurrenceKey
      : null;
  }, [focusedOccurrenceKey, dayOccurrences]);

  const orderedRightOccurrences = useMemo(
    () =>
      effectiveFocusedOccurrenceKey
        ? [
            ...dayOccurrences.filter(
              (o) => o.occurrenceKey === effectiveFocusedOccurrenceKey
            ),
            ...dayOccurrences.filter(
              (o) => o.occurrenceKey !== effectiveFocusedOccurrenceKey
            ),
          ]
        : dayOccurrences,
    [dayOccurrences, effectiveFocusedOccurrenceKey]
  );

  const rightCards = useMemo<RightColumnCard[]>(() => {
    const cards: RightColumnCard[] = [];

    for (const occ of orderedRightOccurrences) {
      const subMap = new Map(occ.subEvents.map((s) => [s.id, s]));
      const showDoneForOcc = expandedDoneEventKeys.has(occ.occurrenceKey);
      const visibleTodos = occ.todos.filter((t) => {
        if (collapsedItemIds.has(t.id)) return false;
        const done = isTodoCompletedOnDate(completions, t.id, selectedDate);
        return !done || showDoneForOcc;
      });
      const openTodos = visibleTodos
        .filter((t) => !isTodoCompletedOnDate(completions, t.id, selectedDate))
        .sort(compareTodosByPriority);
      const doneTodos = visibleTodos
        .filter((t) => isTodoCompletedOnDate(completions, t.id, selectedDate))
        .sort(compareTodosByPriority);

      for (const todo of [...openTodos, ...doneTodos]) {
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
  }, [
    orderedRightOccurrences,
    collapsedItemIds,
    expandedDoneEventKeys,
    completions,
    selectedDate,
  ]);

  const visibleGroups = useMemo(
    () =>
      orderedRightOccurrences
        .map((occ) => {
          const subMap = new Map(occ.subEvents.map((s) => [s.id, s]));
          const uncollapsedTodos = occ.todos.filter(
            (t) => !collapsedItemIds.has(t.id)
          );
          const openTodos = uncollapsedTodos
            .filter((t) => !isTodoCompletedOnDate(completions, t.id, selectedDate))
            .sort(compareTodosByPriority);
          const doneTodos = uncollapsedTodos
            .filter((t) => isTodoCompletedOnDate(completions, t.id, selectedDate))
            .sort(compareTodosByPriority);
          const visibleAttachments = occ.attachments.filter(
            (a) => !collapsedItemIds.has(a.id)
          );
          const isAddingInlineTodo =
            inlineNewTodo?.occurrenceKey === occ.occurrenceKey;
          return {
            occ,
            subMap,
            openTodos,
            doneTodos,
            visibleAttachments,
            isAddingInlineTodo,
          };
        })
        .filter(
          (g) =>
            g.openTodos.length > 0 ||
            g.doneTodos.length > 0 ||
            g.visibleAttachments.length > 0 ||
            g.isAddingInlineTodo
        ),
    [
      orderedRightOccurrences,
      collapsedItemIds,
      completions,
      selectedDate,
      inlineNewTodo?.occurrenceKey,
    ]
  );

  const syncRightColumnToTimeline = useCallback(() => {
    if (!isSplitLayout) return;
    if (effectiveFocusedOccurrenceKey !== null) return;
    if (performance.now() < manualRightScrollUntilRef.current) return;

    const leftScroller = timelineScrollRef.current;
    const rightCol = rightColumnRef.current;
    if (!leftScroller || !rightCol) return;

    const maxRightScroll = Math.max(0, rightCol.scrollHeight - rightCol.clientHeight);
    if (maxRightScroll <= 0) {
      if (rightCol.scrollTop !== 0) rightCol.scrollTop = 0;
      return;
    }

    const anchors: Array<{
      occTop: number;
      occBottom: number;
      occMid: number;
      groupTop: number;
      groupBottom: number;
    }> = [];
    for (const g of visibleGroups) {
      const el = groupRefs.current.get(g.occ.occurrenceKey);
      if (!el) continue;
      const occTop = (g.occ.startMinutes / 60) * hourHeight;
      const occBottom = (g.occ.endMinutes / 60) * hourHeight;
      const occMid = ((g.occ.startMinutes + g.occ.endMinutes) / 2 / 60) * hourHeight;
      anchors.push({
        occTop,
        occBottom,
        occMid,
        groupTop: el.offsetTop,
        groupBottom: el.offsetTop + el.offsetHeight,
      });
    }
    if (anchors.length === 0) return;

    const leftScrollTop = leftScroller.scrollTop;
    const leftClientH = leftScroller.clientHeight;
    const leftMaxScroll = Math.max(0, leftScroller.scrollHeight - leftClientH);

    if (leftScrollTop <= 2) {
      if (rightCol.scrollTop !== 0) rightCol.scrollTop = 0;
      return;
    }
    if (leftMaxScroll > 0 && leftScrollTop >= leftMaxScroll - 2) {
      if (Math.abs(rightCol.scrollTop - maxRightScroll) >= 0.5) {
        rightCol.scrollTop = maxRightScroll;
      }
      return;
    }

    anchors.sort((a, b) => a.occMid - b.occMid);

    const scrollProgress = leftMaxScroll > 0 ? leftScrollTop / leftMaxScroll : 0;
    const focusFraction = 0.15 + 0.7 * scrollProgress;
    const viewY = leftScrollTop + leftClientH * focusFraction;

    const idealFor = (a: (typeof anchors)[number]) => {
      const targetScreenTop = Math.max(
        16,
        Math.min(rightCol.clientHeight - 96, a.occTop - leftScrollTop)
      );
      return a.groupTop - targetScreenTop;
    };

    let targetRightScroll = 0;
    if (viewY <= anchors[0].occMid) {
      const firstIdeal = idealFor(anchors[0]);
      const t =
        anchors[0].occMid > 0
          ? Math.max(0, Math.min(1, viewY / anchors[0].occMid))
          : 1;
      targetRightScroll = firstIdeal * t;
    } else if (viewY >= anchors[anchors.length - 1].occMid) {
      const last = anchors[anchors.length - 1];
      const lastIdeal = idealFor(last);
      const tailSpan = Math.max(1, 24 * hourHeight - last.occMid);
      const t = Math.max(0, Math.min(1, (viewY - last.occMid) / tailSpan));
      targetRightScroll = lastIdeal + (maxRightScroll - lastIdeal) * t;
    } else {
      for (let i = 0; i < anchors.length - 1; i++) {
        const a = anchors[i];
        const b = anchors[i + 1];
        if (viewY >= a.occMid && viewY <= b.occMid) {
          const span = b.occMid - a.occMid;
          const t = span > 0 ? (viewY - a.occMid) / span : 0;
          const idealA = idealFor(a);
          const idealB = idealFor(b);
          targetRightScroll = idealA + (idealB - idealA) * t;
          break;
        }
      }
    }

    const visibleAnchors = anchors.filter(
      (a) =>
        a.occBottom >= leftScrollTop + 12 &&
        a.occTop <= leftScrollTop + leftClientH - 12
    );
    if (visibleAnchors.length > 0) {
      const clamped = Math.max(0, Math.min(maxRightScroll, targetRightScroll));
      const anyVisibleGroupInView = visibleAnchors.some((a) => {
        const topInView = a.groupTop - clamped;
        const bottomInView = a.groupBottom - clamped;
        return bottomInView >= 36 && topInView <= rightCol.clientHeight - 40;
      });
      if (!anyVisibleGroupInView) {
        const primary =
          scrollProgress > 0.65
            ? visibleAnchors[visibleAnchors.length - 1]
            : visibleAnchors[0];
        targetRightScroll =
          primary.groupTop - Math.max(16, Math.min(rightCol.clientHeight * 0.35, primary.occTop - leftScrollTop));
      }
    }

    const finalScroll = Math.max(0, Math.min(maxRightScroll, targetRightScroll));
    if (Math.abs(rightCol.scrollTop - finalScroll) >= 0.5) {
      rightCol.scrollTop = finalScroll;
    }
  }, [isSplitLayout, effectiveFocusedOccurrenceKey, visibleGroups, hourHeight]);

  const recomputeLines = useCallback(() => {
    if (!isSplitLayout || !splitCanvasRef.current || !timelineScrollRef.current) {
      setLines([]);
      return;
    }

    const canvasRect = splitCanvasRef.current.getBoundingClientRect();
    const scrollerRect = timelineScrollRef.current.getBoundingClientRect();
    const rightRect = rightColumnRef.current?.getBoundingClientRect();
    const nextLines: ConnectorLine[] = [];

    for (const card of rightCards) {
      const cardEl = cardRefs.current.get(card.itemId);
      const anchorEl =
        anchorRefs.current.get(card.anchorKey) ||
        anchorRefs.current.get(`ev::${card.occurrence.occurrenceKey}`);

      if (!cardEl || !anchorEl) continue;

      const aRect = anchorEl.getBoundingClientRect();
      const cRect = cardEl.getBoundingClientRect();

      if (aRect.bottom < scrollerRect.top + 1 || aRect.top > scrollerRect.bottom - 1) {
        continue;
      }
      if (rightRect && (cRect.bottom < rightRect.top + 1 || cRect.top > rightRect.bottom - 1)) {
        continue;
      }

      const x1 = aRect.right - canvasRect.left;
      const y1 = Math.max(
        2,
        Math.min(canvasRect.height - 2, aRect.top + aRect.height / 2 - canvasRect.top)
      );
      const x2 = cRect.left - canvasRect.left;
      const y2 = Math.max(
        2,
        Math.min(canvasRect.height - 2, cRect.top + cRect.height / 2 - canvasRect.top)
      );

      const theme = computeEventTheme(
        card.occurrence.colorHex,
        card.occurrence.sameColorOverlapDepth,
        darkMode
      );
      nextLines.push({
        id: card.itemId,
        x1,
        y1,
        x2,
        y2,
        color: theme.connectorStroke,
        highlighted:
          effectiveFocusedOccurrenceKey === null ||
          effectiveFocusedOccurrenceKey === card.occurrence.occurrenceKey,
      });
    }

    setLines(nextLines);
  }, [isSplitLayout, rightCards, effectiveFocusedOccurrenceKey, darkMode]);

  const syncRafRef = useRef<number | null>(null);
  const syncUntilRef = useRef<number>(0);

  const scheduleLinesSync = useCallback(
    (durationMs = 520) => {
      syncUntilRef.current = Math.max(syncUntilRef.current, performance.now() + durationMs);
      if (syncRafRef.current !== null) return;
      const step = () => {
        recomputeLines();
        if (performance.now() < syncUntilRef.current) {
          syncRafRef.current = requestAnimationFrame(step);
        } else {
          syncRafRef.current = null;
        }
      };
      syncRafRef.current = requestAnimationFrame(step);
    },
    [recomputeLines]
  );

  useEffect(() => {
    const el = timelineScrollRef.current;
    if (!el) return;

    if (focusedOccurrenceKey) {
      const focusToken = `${selectedDate}::${focusedOccurrenceKey}`;
      const focusedOcc = dayOccurrences.find((o) => o.occurrenceKey === focusedOccurrenceKey);
      if (focusedOcc && lastFocusedScrollKeyRef.current !== focusToken) {
        el.scrollTop = Math.max(0, (focusedOcc.startMinutes / 60) * hourHeight - 56);
        if (rightColumnRef.current) {
          rightColumnRef.current.scrollTop = 0;
        }
        manualRightScrollUntilRef.current = 0;
        lastFocusedScrollKeyRef.current = focusToken;
        initialScrollDayRef.current = selectedDate;
        scheduleLinesSync(520);
        return;
      }
    } else {
      lastFocusedScrollKeyRef.current = null;
    }

    if (initialScrollDayRef.current !== selectedDate) {
      el.scrollTop = 6 * hourHeight - 16;
      initialScrollDayRef.current = selectedDate;
      manualRightScrollUntilRef.current = 0;
      syncRightColumnToTimeline();
      scheduleLinesSync(520);
    }
  }, [
    selectedDate,
    hourHeight,
    focusedOccurrenceKey,
    dayOccurrences,
    syncRightColumnToTimeline,
    scheduleLinesSync,
  ]);

  useEffect(() => {
    manualRightScrollUntilRef.current = 0;
    if (effectiveFocusedOccurrenceKey !== null) {
      if (rightColumnRef.current) {
        rightColumnRef.current.scrollTop = 0;
      }
    } else {
      syncRightColumnToTimeline();
    }
    scheduleLinesSync(520);
  }, [effectiveFocusedOccurrenceKey, syncRightColumnToTimeline, scheduleLinesSync]);

  useLayoutEffect(() => {
    syncRightColumnToTimeline();
    scheduleLinesSync(520);
  }, [
    syncRightColumnToTimeline,
    scheduleLinesSync,
    isSplitLayout,
    selectedDate,
    dayOccurrences,
    darkMode,
    hourHeight,
    expandedTodoIds,
    expandedDoneEventKeys,
    allTodos,
    completions,
  ]);

  useEffect(() => {
    return () => {
      if (syncRafRef.current !== null) {
        cancelAnimationFrame(syncRafRef.current);
        syncRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onTimelineScroll = () => {
      syncRightColumnToTimeline();
      recomputeLines();
    };
    const onRightOrResize = () => recomputeLines();
    window.addEventListener('resize', onRightOrResize);
    const scroller = timelineScrollRef.current;
    const rightCol = rightColumnRef.current;
    const canvasEl = splitCanvasRef.current;
    const leftTimelineEl = timelineLeftRef.current;
    scroller?.addEventListener('scroll', onTimelineScroll, {passive: true});
    rightCol?.addEventListener('scroll', onRightOrResize, {passive: true});

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        syncRightColumnToTimeline();
        scheduleLinesSync(250);
      });
      if (rightCol) ro.observe(rightCol);
      if (canvasEl) ro.observe(canvasEl);
      if (leftTimelineEl) ro.observe(leftTimelineEl);
    }

    return () => {
      window.removeEventListener('resize', onRightOrResize);
      scroller?.removeEventListener('scroll', onTimelineScroll);
      rightCol?.removeEventListener('scroll', onRightOrResize);
      ro?.disconnect();
    };
  }, [recomputeLines, scheduleLinesSync, syncRightColumnToTimeline, isSplitLayout]);

  const yToMinutes = useCallback(
    (clientY: number): number => {
      const el = timelineLeftRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const relY = clientY - rect.top;
      return clampMinutes(snapMinutes((relY / hourHeight) * 60), 0, MINUTES_IN_DAY);
    },
    [hourHeight]
  );

  useEffect(() => {
    const finishCreateDrag = (draft: {startMinutes: number; currentMinutes: number}) => {
      const s = Math.min(draft.startMinutes, draft.currentMinutes);
      const rawE = Math.max(draft.startMinutes, draft.currentMinutes);
      const e = Math.max(s + 15, rawE === s ? s + 15 : rawE);
      createActiveRef.current = false;
      createDragRef.current = null;
      setCreateDrag(null);
      onCreateEventAt(
        selectedDate,
        minutesToTimeStr(s),
        minutesToTimeStr(clampMinutes(e, 15, MINUTES_IN_DAY))
      );
    };

    const finishMoveDrag = (draft: NonNullable<typeof moveDragRef.current>) => {
      if (draft.hasMoved) {
        triggerSuppressEventClick();
        if (draft.currentStartMinutes !== draft.occ.startMinutes) {
          onMoveOrResize(
            draft.occ.event,
            draft.occ.originalDate,
            dateAndTimeToIso(
              draft.occ.displayDate,
              minutesToTimeStr(draft.currentStartMinutes)
            ),
            dateAndTimeToIso(
              draft.occ.displayDate,
              minutesToTimeStr(draft.currentStartMinutes + draft.durationMinutes)
            )
          );
        }
      }
      if (pendingTouchMoveRef.current) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
      }
      moveActiveRef.current = false;
      moveDragRef.current = null;
      setMoveDrag(null);
    };

    const finishResizeDrag = (draft: NonNullable<typeof resizeDragRef.current>) => {
      if (draft.endMinutes !== draft.occ.endMinutes) {
        triggerSuppressEventClick();
        onMoveOrResize(
          draft.occ.event,
          draft.occ.originalDate,
          dateAndTimeToIso(
            draft.occ.displayDate,
            minutesToTimeStr(draft.occ.startMinutes)
          ),
          dateAndTimeToIso(
            draft.occ.displayDate,
            minutesToTimeStr(draft.endMinutes)
          )
        );
      }
      resizeActiveRef.current = false;
      resizeDragRef.current = null;
      setResizeDrag(null);
    };

    const onMove = (e: PointerEvent) => {
      if (rulerZoom) {
        const dy = e.clientY - rulerZoom.startClientY;
        const nextHeight = Math.max(
          32,
          Math.min(160, Math.round(rulerZoom.startHourHeight + dy * 0.5))
        );
        setHourHeight(nextHeight);
        const scroller = timelineScrollRef.current;
        if (scroller) {
          scroller.scrollTop = Math.max(
            0,
            rulerZoom.anchorHour * nextHeight - rulerZoom.pointerOffsetInScroller
          );
        }
        return;
      }

      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        const dx = Math.abs(e.clientX - pendingTouchResizeRef.current.startClientX);
        const dy = Math.abs(e.clientY - pendingTouchResizeRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingTouchResizeRef.current.timerId);
          pendingTouchResizeRef.current = null;
          resizeActiveRef.current = false;
        }
        return;
      }

      if (pendingTouchMoveRef.current && !pendingTouchMoveRef.current.activated) {
        const dx = Math.abs(e.clientX - pendingTouchMoveRef.current.startClientX);
        const dy = Math.abs(e.clientY - pendingTouchMoveRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingTouchMoveRef.current.timerId);
          pendingTouchMoveRef.current = null;
          moveActiveRef.current = false;
        }
        return;
      }

      if (pendingCreateRef.current && !pendingCreateRef.current.activated) {
        const dx = Math.abs(e.clientX - pendingCreateRef.current.startClientX);
        const dy = Math.abs(e.clientY - pendingCreateRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingCreateRef.current.timerId);
          if (pendingCreateRef.current.pointerType === 'touch') {
            // Touch movement BEFORE hold threshold means scrolling — never create!
            pendingCreateRef.current = null;
            createActiveRef.current = false;
            return;
          }
          pendingCreateRef.current.activated = true;
          createActiveRef.current = true;
          const nextDraft = {
            startMinutes: pendingCreateRef.current.startMinutes,
            currentMinutes: yToMinutes(e.clientY),
          };
          createDragRef.current = nextDraft;
          setCreateDrag(nextDraft);
        }
        return;
      }

      if (createActiveRef.current || createDragRef.current) {
        const nextMins = yToMinutes(e.clientY);
        setCreateDrag((prev) => {
          if (!prev) return null;
          const next = {...prev, currentMinutes: nextMins};
          createDragRef.current = next;
          return next;
        });
      } else if (moveDragRef.current) {
        const activeMove = moveDragRef.current;
        const dx = Math.abs(e.clientX - activeMove.startClientX);
        const dy = Math.abs(e.clientY - activeMove.startClientY);
        const moved = activeMove.hasMoved || dx > 5 || dy > 5;
        const nextStart = clampMinutes(
          snapMinutes(yToMinutes(e.clientY) - activeMove.offsetMinutes),
          0,
          MINUTES_IN_DAY - activeMove.durationMinutes
        );
        setMoveDrag((prev) => {
          if (!prev) return null;
          const next = {
            ...prev,
            hasMoved: moved,
            currentStartMinutes: nextStart,
          };
          moveDragRef.current = next;
          return next;
        });
      } else if (resizeDragRef.current) {
        const activeResize = resizeDragRef.current;
        const nextEnd = clampMinutes(
          Math.max(activeResize.occ.startMinutes + 15, yToMinutes(e.clientY)),
          activeResize.occ.startMinutes + 15,
          MINUTES_IN_DAY
        );
        setResizeDrag((prev) => {
          if (!prev) return null;
          const next = {...prev, endMinutes: nextEnd};
          resizeDragRef.current = next;
          return next;
        });
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        const dx = Math.abs(touch.clientX - pendingTouchResizeRef.current.startClientX);
        const dy = Math.abs(touch.clientY - pendingTouchResizeRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingTouchResizeRef.current.timerId);
          pendingTouchResizeRef.current = null;
          resizeActiveRef.current = false;
        }
        return;
      }
      if (pendingTouchMoveRef.current && !pendingTouchMoveRef.current.activated) {
        const dx = Math.abs(touch.clientX - pendingTouchMoveRef.current.startClientX);
        const dy = Math.abs(touch.clientY - pendingTouchMoveRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingTouchMoveRef.current.timerId);
          pendingTouchMoveRef.current = null;
          moveActiveRef.current = false;
        }
        return;
      }
      if (pendingCreateRef.current && !pendingCreateRef.current.activated) {
        const dx = Math.abs(touch.clientX - pendingCreateRef.current.startClientX);
        const dy = Math.abs(touch.clientY - pendingCreateRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingCreateRef.current.timerId);
          pendingCreateRef.current = null;
          createActiveRef.current = false;
        }
        return;
      }
      if (createActiveRef.current || createDragRef.current) {
        if (e.cancelable) e.preventDefault();
        const nextMins = yToMinutes(touch.clientY);
        setCreateDrag((prev) => {
          if (!prev) return null;
          const next = {...prev, currentMinutes: nextMins};
          createDragRef.current = next;
          return next;
        });
      } else if (moveActiveRef.current || moveDragRef.current) {
        if (e.cancelable) e.preventDefault();
        const activeMove = moveDragRef.current;
        if (!activeMove) return;
        const nextStart = clampMinutes(
          snapMinutes(yToMinutes(touch.clientY) - activeMove.offsetMinutes),
          0,
          MINUTES_IN_DAY - activeMove.durationMinutes
        );
        setMoveDrag((prev) => {
          if (!prev) return null;
          const next = {
            ...prev,
            hasMoved: true,
            currentStartMinutes: nextStart,
          };
          moveDragRef.current = next;
          return next;
        });
      } else if (resizeActiveRef.current || resizeDragRef.current) {
        if (e.cancelable) e.preventDefault();
        const activeResize = resizeDragRef.current;
        if (!activeResize) return;
        const nextEnd = clampMinutes(
          Math.max(activeResize.occ.startMinutes + 15, yToMinutes(touch.clientY)),
          activeResize.occ.startMinutes + 15,
          MINUTES_IN_DAY
        );
        setResizeDrag((prev) => {
          if (!prev) return null;
          const next = {...prev, endMinutes: nextEnd};
          resizeDragRef.current = next;
          return next;
        });
      }
    };

    const onCancel = (e?: Event) => {
      // Once mobile hold-to-create/move/resize is active, ignore synthetic pointercancel from touch scroll latch
      if (
        e?.type === 'pointercancel' &&
        (createActiveRef.current || moveActiveRef.current || resizeActiveRef.current)
      ) {
        return;
      }
      if (pendingCreateRef.current) {
        window.clearTimeout(pendingCreateRef.current.timerId);
        pendingCreateRef.current = null;
      }
      if (pendingTouchMoveRef.current) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
      }
      if (pendingTouchResizeRef.current) {
        window.clearTimeout(pendingTouchResizeRef.current.timerId);
        pendingTouchResizeRef.current = null;
      }
      createActiveRef.current = false;
      moveActiveRef.current = false;
      resizeActiveRef.current = false;
      createDragRef.current = null;
      moveDragRef.current = null;
      resizeDragRef.current = null;
      setCreateDrag(null);
      setMoveDrag(null);
      setResizeDrag(null);
      setRulerZoom(null);
    };

    const onUp = () => {
      if (rulerZoom) {
        setRulerZoom(null);
        return;
      }

      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        window.clearTimeout(pendingTouchResizeRef.current.timerId);
        pendingTouchResizeRef.current = null;
        resizeActiveRef.current = false;
        return;
      }

      if (pendingTouchMoveRef.current && !pendingTouchMoveRef.current.activated) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
        moveActiveRef.current = false;
        return;
      }

      if (pendingCreateRef.current) {
        const wasActivated = pendingCreateRef.current.activated;
        window.clearTimeout(pendingCreateRef.current.timerId);
        pendingCreateRef.current = null;
        if (!wasActivated) {
          createActiveRef.current = false;
          triggerSuppressEventClick();
          onFocusOccurrence(null);
          return;
        }
      }

      const activeDraft = createDragRef.current || createDrag;
      if (activeDraft) {
        finishCreateDrag(activeDraft);
      } else if (moveDragRef.current) {
        finishMoveDrag(moveDragRef.current);
      } else if (resizeDragRef.current) {
        finishResizeDrag(resizeDragRef.current);
      }
    };

    const onTouchEnd = () => {
      if (pendingCreateRef.current && !pendingCreateRef.current.activated) {
        window.clearTimeout(pendingCreateRef.current.timerId);
        pendingCreateRef.current = null;
        return;
      }
      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        window.clearTimeout(pendingTouchResizeRef.current.timerId);
        pendingTouchResizeRef.current = null;
        return;
      }
      if (pendingTouchMoveRef.current && !pendingTouchMoveRef.current.activated) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
        return;
      }
      if (createActiveRef.current && createDragRef.current) {
        finishCreateDrag(createDragRef.current);
      } else if (moveActiveRef.current && moveDragRef.current) {
        finishMoveDrag(moveDragRef.current);
      } else if (resizeActiveRef.current && resizeDragRef.current) {
        finishResizeDrag(resizeDragRef.current);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('touchmove', onTouchMove, {passive: false});
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, [
    rulerZoom,
    createDrag,
    selectedDate,
    yToMinutes,
    onCreateEventAt,
    onMoveOrResize,
    onFocusOccurrence,
    triggerSuppressEventClick,
  ]);

  const toggleDoneGroup = (occurrenceKey: string) => {
    setExpandedDoneEventKeys((prev) => {
      const next = new Set(prev);
      if (next.has(occurrenceKey)) next.delete(occurrenceKey);
      else next.add(occurrenceKey);
      return next;
    });
  };

  const toggleCollapseItem = (itemId: string) => {
    setCollapsedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const toggleTodoExpand = (todoId: string) => {
    setExpandedTodoIds((prev) => {
      const next = new Set(prev);
      if (next.has(todoId)) next.delete(todoId);
      else next.add(todoId);
      return next;
    });
  };

  const moveTodoWithinEvent = async (
    openList: TodoItem[],
    doneList: TodoItem[],
    todoId: string,
    delta: -1 | 1
  ) => {
    const moveRes = computeArrowMoveWithPriority(openList, todoId, delta);
    if (!moveRes) return;
    markRecentlyMoved(todoId);
    const fullIds = [...moveRes.orderedIds, ...doneList.map((d) => d.id)];
    await onReorderEventTodos(fullIds, moveRes.priorityUpdates);
  };

  const cycleTodoPriority = async (todo: TodoItem) => {
    const nextPriority = nextTodoPriority(todo.priority);
    markRecentlyMoved(todo.id);
    await onUpdateTodoFields(todo.id, {priority: nextPriority});
  };

  const hours = Array.from({length: 24}, (_, i) => i);
  const mobileOverlayOcc = mobileOverlayOccKey
    ? dayOccurrences.find((o) => o.occurrenceKey === mobileOverlayOccKey) || null
    : null;

  const renderAssignPopover = (todo: TodoItem) => {
    if (assignPopoverTodoId !== todo.id) return null;
    return (
      <TodoMovePopover
        todo={todo}
        defaultDate={selectedDate}
        getOccurrencesForDate={(d) =>
          getOccurrencesForDate
            ? getOccurrencesForDate(d)
            : d === selectedDate
            ? dayOccurrences
            : occurrences.filter((o) => o.displayDate === d)
        }
        onSelectTarget={(evId, subId, targetDate) =>
          onReassignTodo(todo.id, evId, subId, targetDate)
        }
        onClose={() => setAssignPopoverTodoId(null)}
        popoverDataAttr="day"
      />
    );
  };

  const renderSubtasksSection = (todo: TodoItem, isRecurringContext: boolean) => {
    const subtasks = todo.subtasks || [];
    const isExpanded = expandedTodoIds.has(todo.id);
    if (!isExpanded) return null;

    return (
      <div
        className="mt-2 space-y-1.5 border-t border-current/15 pt-2 pl-6"
        onClick={(e) => e.stopPropagation()}
      >
        {subtasks.map((st) => {
          const stDone = isSubtaskCompletedOnDate(st, selectedDate, isRecurringContext);
          return (
            <div key={st.id} className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  void onToggleTodoSubtask(todo.id, st.id, selectedDate, isRecurringContext)
                }
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span
                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                    stDone
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-current/40 bg-white/80'
                  }`}
                >
                  {stDone && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <span className={`truncate ${stDone ? 'line-through opacity-55' : ''}`}>
                  {st.title}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void onDeleteTodoSubtask(todo.id, st.id)}
                className="rounded p-0.5 opacity-50 hover:opacity-100"
                aria-label="Unteraufgabe entfernen"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        <form
          className="flex items-center gap-1.5 pt-0.5"
          onSubmit={async (e) => {
            e.preventDefault();
            const val = (subtaskInputs[todo.id] || '').trim();
            if (!val) return;
            setSubtaskInputs((prev) => ({...prev, [todo.id]: ''}));
            await onAddTodoSubtask(todo.id, val);
          }}
        >
          <input
            type="text"
            value={subtaskInputs[todo.id] || ''}
            onChange={(e) =>
              setSubtaskInputs((prev) => ({...prev, [todo.id]: e.target.value}))
            }
            onBlur={async () => {
              const val = (subtaskInputs[todo.id] || '').trim();
              if (!val) return;
              setSubtaskInputs((prev) => ({...prev, [todo.id]: ''}));
              await onAddTodoSubtask(todo.id, val);
            }}
            placeholder="Unteraufgabe hinzufügen (Enter / Verlassen speichert)..."
            className="min-w-0 flex-1 rounded-lg border border-current/20 bg-white/90 px-2 py-1 text-[11px] text-slate-900 outline-none focus:border-blue-500"
          />
        </form>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Sub-Header */}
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
          {birthdayTodos.length > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 shadow-xs ring-1 ring-rose-300/80"
              title={`Geburtstag: ${birthdayTodos.map((b) => b.title).join(', ')}`}
            >
              <Cake className="h-4 w-4 shrink-0 text-rose-600" />
              <span className="hidden max-w-[180px] truncate sm:inline">
                {birthdayTodos.map((b) => b.title).join(', ')}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {effectiveFocusedOccurrenceKey && (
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
      </div>

      {/* Loose Day To-Dos Strip */}
      <div
        onDragOver={(e) => {
          if (!draggingTodoId) return;
          e.preventDefault();
          setDropTarget({type: 'loose'});
        }}
        onDragLeave={() => {
          setDropTarget((prev) => (prev?.type === 'loose' ? null : prev));
        }}
        onDrop={async (e) => {
          e.preventDefault();
          const droppedId = draggingTodoId || e.dataTransfer.getData('text/plain');
          setDraggingTodoId(null);
          setDropTarget(null);
          if (!droppedId) return;
          await onReassignTodo(droppedId, null, null, selectedDate);
        }}
        className={`border-b border-slate-200 px-4 py-2.5 transition-colors lg:px-6 ${
          dropTarget?.type === 'loose'
            ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-400'
            : 'bg-slate-50/70'
        }`}
      >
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
              const val = looseInput.trim();
              if (!val || looseSavingRef.current) return;
              looseSavingRef.current = true;
              setLooseInput('');
              try {
                await onQuickAddLooseTodo(val, selectedDate);
              } finally {
                looseSavingRef.current = false;
              }
            }}
          >
            <input
              type="text"
              value={looseInput}
              onChange={(e) => setLooseInput(e.target.value)}
              onBlur={async () => {
                const val = looseInput.trim();
                if (!val || looseSavingRef.current) return;
                looseSavingRef.current = true;
                setLooseInput('');
                try {
                  await onQuickAddLooseTodo(val, selectedDate);
                } finally {
                  looseSavingRef.current = false;
                }
              }}
              placeholder="Loses To-Do hinzufügen..."
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
            />
          </form>
        </div>

        {looseTodos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {looseTodos.map((todo) => {
              const done = isTodoCompletedOnDate(completions, todo.id, selectedDate);
              const prio = getPriorityMeta(todo.priority);
              const subtasks = todo.subtasks || [];
              const doneSub = subtasks.filter((st) =>
                isSubtaskCompletedOnDate(st, selectedDate, Boolean(todo.recurrence_rule))
              ).length;
              const isExpanded = expandedTodoIds.has(todo.id);
              const isRecent = recentlyMovedTodoId === todo.id;
              const isJumpHighlighted = highlightedLooseTodoId === todo.id;

              return (
                <div
                  key={todo.id}
                  ref={(el) => {
                    if (el) looseTodoRefs.current.set(todo.id, el);
                    else looseTodoRefs.current.delete(todo.id);
                  }}
                  draggable
                  onDragStart={(e) => {
                    setDraggingTodoId(todo.id);
                    e.dataTransfer.setData('text/plain', todo.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setDraggingTodoId(null);
                    setDropTarget(null);
                  }}
                  className="relative"
                >
                  <motion.div
                    animate={
                      isJumpHighlighted
                        ? {
                            scale: [1, 1.07, 1, 1.07, 1],
                            backgroundColor: darkMode
                              ? ['#111A2E', '#1E3A8A', '#111A2E', '#1E3A8A', '#111A2E']
                              : ['#FFFFFF', '#DBEAFE', '#FFFFFF', '#DBEAFE', '#FFFFFF'],
                            boxShadow: [
                              '0 0 0 0px rgba(37, 99, 235, 0)',
                              '0 0 0 4px rgba(37, 99, 235, 0.55)',
                              '0 0 0 0px rgba(37, 99, 235, 0)',
                              '0 0 0 4px rgba(37, 99, 235, 0.55)',
                              '0 0 0 0px rgba(37, 99, 235, 0)',
                            ],
                          }
                        : undefined
                    }
                    transition={
                      isJumpHighlighted ? {duration: 1.4, ease: 'easeInOut'} : undefined
                    }
                    className={`rounded-lg border px-2 py-1 text-xs transition-all ${
                      isJumpHighlighted || isRecent
                        ? 'border-blue-500 bg-blue-50/90 ring-2 ring-blue-500/80 shadow-sm'
                        : 'border-slate-200 bg-white'
                    } ${draggingTodoId === todo.id ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center gap-1">
                      <GripVertical className="h-3 w-3 shrink-0 cursor-grab text-slate-300" />
                      <button
                        type="button"
                        onClick={() => onToggleTodo(todo.id, selectedDate)}
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          done
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                        aria-label="Abhaken"
                      >
                        {done && <Check className="h-3 w-3" />}
                      </button>

                      {editingTodoId === todo.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={editingTodoTitle}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEditingTodoTitle(e.target.value)}
                          onBlur={async () => {
                            const clean = editingTodoTitle.trim();
                            setEditingTodoId(null);
                            if (clean && clean !== todo.title) {
                              await onUpdateTodoFields(todo.id, {title: clean});
                            }
                          }}
                          onKeyDown={async (e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const clean = editingTodoTitle.trim();
                              setEditingTodoId(null);
                              if (clean && clean !== todo.title) {
                                await onUpdateTodoFields(todo.id, {title: clean});
                              }
                            } else if (e.key === 'Escape') {
                              setEditingTodoId(null);
                            }
                          }}
                          className="min-w-[110px] rounded border border-blue-400 bg-white px-1.5 py-0.5 text-xs text-slate-900 outline-none"
                        />
                      ) : (
                        <div
                          onClick={() => {
                            if (suppressTodoExpandIdRef.current === todo.id) {
                              suppressTodoExpandIdRef.current = null;
                              return;
                            }
                            toggleTodoExpand(todo.id);
                          }}
                          onPointerDown={(e) => startTodoTitleLongPress(e, todo)}
                          onPointerMove={moveTodoTitleLongPress}
                          onPointerUp={clearTodoTitleLongPress}
                          onPointerCancel={clearTodoTitleLongPress}
                          onContextMenu={(e) => {
                            if (suppressTodoExpandIdRef.current === todo.id) {
                              e.preventDefault();
                            }
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingTodoId(todo.id);
                            setEditingTodoTitle(todo.title);
                          }}
                          className="flex min-w-0 cursor-pointer select-none items-center gap-1.5 text-left sm:select-auto"
                          title="Klicken: Unteraufgaben · Gedrückt halten oder Doppelklick: Umbenennen"
                        >
                          <span className={done ? 'text-slate-400 line-through' : 'text-slate-800'}>
                            {todo.title}
                          </span>
                          {subtasks.length > 0 && (
                            <span className="font-mono-tabular text-[10px] text-slate-500">
                              · {doneSub} von {subtasks.length} abgeschlossen
                            </span>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateTodoFields(todo.id, {is_starred: !todo.is_starred})
                        }
                        className={`rounded p-0.5 ${
                          todo.is_starred
                            ? 'text-amber-500 hover:bg-amber-50'
                            : 'text-slate-300 hover:bg-slate-100 hover:text-amber-500'
                        }`}
                        title={todo.is_starred ? 'Stern entfernen' : 'Mit Stern markieren'}
                        aria-label="Stern umschalten"
                      >
                        <Star
                          className="h-3 w-3"
                          fill={todo.is_starred ? 'currentColor' : 'none'}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateTodoFields(todo.id, {is_birthday: !todo.is_birthday})
                        }
                        className={`rounded p-0.5 ${
                          todo.is_birthday
                            ? 'bg-rose-50 text-rose-500 hover:bg-rose-100'
                            : 'text-slate-300 hover:bg-slate-100 hover:text-rose-500'
                        }`}
                        title={
                          todo.is_birthday
                            ? 'Geburtstag entfernen'
                            : 'Als Geburtstag markieren'
                        }
                        aria-label="Als Geburtstag markieren"
                      >
                        <Cake className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void cycleTodoPriority(todo)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:brightness-95 ${prio.className}`}
                        title="Priorität wechseln (Niedrig → Mittel → Hoch)"
                      >
                        {prio.shortLabel}
                      </button>
                      <button
                        type="button"
                        data-day-popover-trigger="true"
                        onClick={() =>
                          setAssignPopoverTodoId((prev) => (prev === todo.id ? null : todo.id))
                        }
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        title="Termin oder Untertermin zuweisen"
                        aria-label="Zuweisen"
                      >
                        <ArrowRightLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLooseTodoRecurrence(todo)}
                        className={`rounded p-0.5 hover:bg-slate-100 ${
                          todo.recurrence_rule ? 'text-blue-600' : 'text-slate-400'
                        }`}
                        title="Wiederholung einstellen"
                      >
                        <Repeat className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteTodo(todo.id)}
                        className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="To-Do direkt löschen"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>

                    {isExpanded && renderSubtasksSection(todo, Boolean(todo.recurrence_rule))}
                  </motion.div>

                  {renderAssignPopover(todo)}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Split Workspace */}
      <div ref={splitCanvasRef} className="relative flex flex-1 overflow-hidden bg-white">
        {isSplitLayout && lines.length > 0 && (
          <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full">
            {lines.map((ln) => {
              const midX = ln.x1 + Math.max(24, (ln.x2 - ln.x1) * 0.5);
              const d = `M ${ln.x1} ${ln.y1} C ${midX} ${ln.y1}, ${midX} ${ln.y2}, ${ln.x2} ${ln.y2}`;
              return (
                <path
                  key={ln.id}
                  d={d}
                  fill="none"
                  stroke={ln.color}
                  strokeWidth={ln.highlighted ? (darkMode ? 2 : 1.8) : darkMode ? 1.25 : 1}
                  strokeOpacity={ln.highlighted ? (darkMode ? 0.95 : 0.85) : darkMode ? 0.42 : 0.25}
                />
              );
            })}
          </svg>
        )}

        {/* Left Column: Scrollable 24h Day Timeline (strict overflow-x-hidden so timeline never shifts sideways) */}
        <div
          ref={timelineScrollRef}
          onWheel={() => {
            manualRightScrollUntilRef.current = 0;
          }}
          onTouchStart={() => {
            manualRightScrollUntilRef.current = 0;
          }}
          onPointerDown={() => {
            manualRightScrollUntilRef.current = 0;
          }}
          className={`overflow-y-auto overflow-x-hidden bg-transparent ${
            createDrag || moveDrag || resizeDrag ? 'touch-none' : 'touch-pan-y'
          } ${isSplitLayout ? 'w-[54%] border-r border-slate-200 lg:w-[56%]' : 'w-full'}`}
        >
          <div
            ref={timelineLeftRef}
            className="relative grid select-none grid-cols-[54px_minmax(0,1fr)]"
            style={{height: 24 * hourHeight}}
            onContextMenu={(e) => {
              if (
                createActiveRef.current ||
                pendingCreateRef.current ||
                moveActiveRef.current ||
                pendingTouchMoveRef.current ||
                resizeActiveRef.current ||
                pendingTouchResizeRef.current
              ) {
                e.preventDefault();
              }
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if (dismissTapRef.current) return;
              if ((e.target as HTMLElement).closest('[data-day-event="true"]')) return;
              if ((e.target as HTMLElement).closest('[data-day-ruler="true"]')) return;
              if ((e.target as HTMLElement).closest('[data-day-popover="true"]')) return;
              if ((e.target as HTMLElement).closest('[data-clock-popover="true"]')) return;

              if (
                inlineNewTodo ||
                inlineNewSub ||
                editingTimeOccKey ||
                editingCatOccKey ||
                editingSubEventTimeId ||
                assignPopoverTodoId
              ) {
                flushInlineDrafts();
                setEditingCatOccKey(null);
                setEditingSubEventTimeId(null);
                setShowInlineColorWheel(false);
                setAssignPopoverTodoId(null);
                return;
              }

              const startMinutes = yToMinutes(e.clientY);
              const pointerType = e.pointerType || 'mouse';
              const holdMs = pointerType === 'touch' ? 480 : 350;

              const timerId = window.setTimeout(() => {
                if (pendingCreateRef.current && !pendingCreateRef.current.activated) {
                  pendingCreateRef.current.activated = true;
                  createActiveRef.current = true;
                  try {
                    navigator.vibrate?.(15);
                  } catch {
                    // ignore
                  }
                  const nextDraft = {
                    startMinutes,
                    currentMinutes: startMinutes,
                  };
                  createDragRef.current = nextDraft;
                  setCreateDrag(nextDraft);
                }
              }, holdMs);

              pendingCreateRef.current = {
                startClientX: e.clientX,
                startClientY: e.clientY,
                startMinutes,
                pointerType,
                timerId,
                activated: false,
              };
            }}
          >
            {/* Hour labels (Drag vertically to resize hourHeight) */}
            <div
              data-day-ruler="true"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                const scroller = timelineScrollRef.current;
                const leftEl = timelineLeftRef.current;
                if (!scroller || !leftEl) return;
                const leftRect = leftEl.getBoundingClientRect();
                const scrollerRect = scroller.getBoundingClientRect();
                setRulerZoom({
                  startClientY: e.clientY,
                  startHourHeight: hourHeight,
                  anchorHour: Math.max(0, (e.clientY - leftRect.top) / hourHeight),
                  pointerOffsetInScroller: e.clientY - scrollerRect.top,
                });
              }}
              className="relative z-20 cursor-ns-resize touch-none border-r border-slate-200 bg-slate-50/95 select-none hover:bg-slate-100"
              title="Nach oben oder unten ziehen, um die Zeitskala zu stauchen oder zu strecken"
            >
              {hours.map((h) => (
                <div
                  key={h}
                  className="relative border-b border-slate-100"
                  style={{height: hourHeight}}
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
                  style={{height: hourHeight}}
                >
                  <div
                    className="border-b border-dotted border-slate-100"
                    style={{height: hourHeight / 2}}
                  />
                </div>
              ))}

              {/* Current Time Red Line */}
              {selectedDate === todayStr && (
                <div
                  className="pointer-events-none absolute left-0 right-3 z-30 flex items-center"
                  style={{
                    top: (nowMinutes / 60) * hourHeight,
                    transform: 'translateY(-50%)',
                  }}
                  aria-hidden="true"
                >
                  <span className="-ml-1 h-2 w-2 shrink-0 rounded-full bg-red-500 shadow-xs" />
                  <div className="h-[1.5px] flex-1 bg-red-500" />
                </div>
              )}

              {/* Drag-to-Create Preview */}
              {createDrag && (
                <div
                  className="pointer-events-none absolute left-2 right-6 z-30 rounded-xl border border-blue-500 bg-blue-500/15 px-3 py-1.5"
                  style={{
                    top:
                      (Math.min(createDrag.startMinutes, createDrag.currentMinutes) /
                        60) *
                      hourHeight,
                    height: Math.max(
                      16,
                      (Math.max(
                        15,
                        Math.abs(createDrag.currentMinutes - createDrag.startMinutes)
                      ) /
                        60) *
                        hourHeight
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
                          15,
                        Math.max(createDrag.startMinutes, createDrag.currentMinutes)
                      )
                    )}
                  </span>
                </div>
              )}

              {/* Drag-to-Move Ghost Indicator */}
              {moveDrag && moveDrag.hasMoved && (
                <div
                  className="pointer-events-none absolute left-2 right-6 z-40 rounded-xl border-2 border-dashed border-slate-900 bg-slate-900/10 px-3 py-1.5"
                  style={{
                    top: (moveDrag.currentStartMinutes / 60) * hourHeight,
                    height: Math.max(
                      24,
                      (moveDrag.durationMinutes / 60) * hourHeight
                    ),
                  }}
                >
                  <span className="font-mono-tabular text-xs font-semibold text-slate-900">
                    {minutesToTimeStr(moveDrag.currentStartMinutes)} –{' '}
                    {minutesToTimeStr(
                      moveDrag.currentStartMinutes + moveDrag.durationMinutes
                    )}
                  </span>
                </div>
              )}

              {dayOccurrences.map((occ) => {
                const isBeingMoved =
                  moveDrag?.hasMoved &&
                  moveDrag.occ.occurrenceKey === occ.occurrenceKey;
                const isResizing = resizeDrag?.occ.occurrenceKey === occ.occurrenceKey;
                const endMins = isResizing ? resizeDrag.endMinutes : occ.endMinutes;
                const topPx = (occ.startMinutes / 60) * hourHeight;
                const heightPx = Math.max(
                  24,
                  ((endMins - occ.startMinutes) / 60) * hourHeight
                );
                const isCompact = heightPx < 42;
                const theme = computeEventTheme(occ.colorHex, occ.sameColorOverlapDepth);
                const cardSurfaceBg = occ.isCancelled
                  ? darkMode
                    ? '#1E293B'
                    : '#F1F5F9'
                  : theme.surfaceBg;
                const cardSurfaceBorder = occ.isCancelled
                  ? darkMode
                    ? '#334155'
                    : '#CBD5E1'
                  : theme.surfaceBorder;
                const cardSurfaceText = occ.isCancelled
                  ? darkMode
                    ? '#94A3B8'
                    : '#64748B'
                  : theme.surfaceText;
                const cardMutedText = occ.isCancelled
                  ? darkMode
                    ? '#64748B'
                    : '#94A3B8'
                  : theme.surfaceMutedText;

                const isFocused = effectiveFocusedOccurrenceKey === occ.occurrenceKey;
                const isDimmed =
                  effectiveFocusedOccurrenceKey !== null &&
                  effectiveFocusedOccurrenceKey !== occ.occurrenceKey;

                const tabItems = [
                  ...[...occ.todos]
                    .filter((t) => !isTodoCompletedOnDate(completions, t.id, occ.displayDate))
                    .sort(compareTodosByPriority)
                    .map((t) => ({id: t.id, kind: 'todo' as const, title: t.title})),
                  ...occ.attachments.map((a) => ({
                    id: a.id,
                    kind: 'attachment' as const,
                    title: a.title,
                  })),
                ];

                const doneTodoCount = occ.todos.filter((t) =>
                  isTodoCompletedOnDate(completions, t.id, occ.displayDate)
                ).length;

                const isInlineTodoOpen =
                  inlineNewTodo?.occurrenceKey === occ.occurrenceKey;
                const isInlineSubOpen =
                  inlineNewSub?.occurrenceKey === occ.occurrenceKey;
                const isEditingTitle = editingTitleOccKey === occ.occurrenceKey;
                const isEditingTime = editingTimeOccKey === occ.occurrenceKey;
                const isEditingCat = editingCatOccKey === occ.occurrenceKey;
                const isSettingsOpen = settingsMenuOccKey === occ.occurrenceKey;
                const collapseButtonsToSettings = isCompact || occ.layoutWidthPct < 50;
                const isInlineEditing = isEditingTime || isEditingCat;
                const isEventDropTarget =
                  dropTarget?.type === 'event' &&
                  dropTarget.occurrenceKey === occ.occurrenceKey;

                const tabPacking = computeTabPacking(
                  heightPx,
                  tabItems.length + 1,
                  isCompact ? 16 : 22,
                  3
                );

                const cardZIndex =
                  isInlineSubOpen || isInlineEditing || isSettingsOpen
                    ? 50
                    : isFocused
                      ? 35
                      : 20 + occ.layoutZOffset;

                const commitTitleEdit = async () => {
                  const trimmed = editingTitleVal.trim();
                  setEditingTitleOccKey(null);
                  if (trimmed && trimmed !== occ.title) {
                    await onUpdateEventDetails(occ, {title: trimmed});
                  }
                };

                const commitTimeEdit = () => {
                  setEditingTimeOccKey(null);
                  if (!editingStartVal || !editingEndVal || editingEndVal <= editingStartVal) {
                    return;
                  }
                  const newStartIso = dateAndTimeToIso(occ.displayDate, editingStartVal);
                  const newEndIso = dateAndTimeToIso(occ.displayDate, editingEndVal);
                  const oldStartStr = minutesToTimeStr(occ.startMinutes);
                  const oldEndStr = minutesToTimeStr(occ.endMinutes);
                  if (editingStartVal !== oldStartStr || editingEndVal !== oldEndStr) {
                    onMoveOrResize(occ.event, occ.originalDate, newStartIso, newEndIso);
                  }
                };

                const renderInlineSubForm = (inlineInsideCard: boolean) => {
                  if (!isInlineSubOpen || !inlineNewSub) return null;
                  return (
                    <form
                      data-day-popover="true"
                      style={inlineInsideCard ? undefined : inlineSubPopoverDrag.dragStyle}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const hasAny = Boolean(
                          inlineNewSub.title.trim() ||
                            inlineNewSub.startTime.trim() ||
                            inlineNewSub.endTime.trim()
                        );
                        if (!hasAny) return;
                        inlineNewSubRef.current = null;
                        setInlineNewSub(null);
                        await onCreateSubEvent(
                          occ.event.id,
                          inlineNewSub.title.trim() || 'Untertermin',
                          inlineNewSub.startTime || undefined,
                          inlineNewSub.endTime || undefined
                        );
                      }}
                      className={
                        inlineInsideCard
                          ? 'mt-1.5 space-y-1.5 rounded-lg border border-black/15 bg-white/95 p-2 text-slate-900 shadow-sm'
                          : 'absolute left-0 right-0 top-full z-50 mt-1 space-y-1.5 rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 shadow-xl'
                      }
                    >
                      {!inlineInsideCard && (
                        <div
                          onPointerDown={inlineSubPopoverDrag.onDragHandlePointerDown}
                          className="flex cursor-grab touch-none items-center justify-between text-[11px] font-semibold text-slate-600 select-none active:cursor-grabbing"
                        >
                          <span className="inline-flex items-center gap-1">
                            <GripHorizontal className="h-3 w-3 text-slate-400" />
                            <span>Untertermin anlegen</span>
                          </span>
                        </div>
                      )}
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          value={inlineNewSub.title}
                          onChange={(e) =>
                            setInlineNewSub((prev) =>
                              prev ? {...prev, title: e.target.value} : prev
                            )
                          }
                          placeholder="Untertermin-Titel..."
                          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            inlineNewSubRef.current = null;
                            setInlineNewSub(null);
                          }}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Verwerfen"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <ClockTimePicker
                          compact
                          allowEmpty
                          value={inlineNewSub.startTime}
                          onChange={(val) =>
                            setInlineNewSub((prev) =>
                              prev ? {...prev, startTime: val} : prev
                            )
                          }
                          ariaLabel="Startzeit Untertermin"
                          className="w-full"
                        />
                        <ClockTimePicker
                          compact
                          allowEmpty
                          value={inlineNewSub.endTime}
                          onChange={(val) =>
                            setInlineNewSub((prev) =>
                              prev ? {...prev, endTime: val} : prev
                            )
                          }
                          ariaLabel="Endzeit Untertermin"
                          className="w-full"
                        />
                      </div>
                    </form>
                  );
                };

                return (
                  <div
                    key={occ.occurrenceKey}
                    data-day-event="true"
                    onClickCapture={(e) => {
                      if (
                        isSplitLayout &&
                        effectiveFocusedOccurrenceKey !== null &&
                        effectiveFocusedOccurrenceKey !== occ.occurrenceKey
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        onFocusOccurrence(null);
                      }
                    }}
                    ref={(el) => {
                      if (el) anchorRefs.current.set(`ev::${occ.occurrenceKey}`, el);
                      else anchorRefs.current.delete(`ev::${occ.occurrenceKey}`);
                    }}
                    onDragOver={(e) => {
                      if (!draggingTodoId) return;
                      e.preventDefault();
                      setDropTarget({
                        type: 'event',
                        occurrenceKey: occ.occurrenceKey,
                        eventId: occ.event.id,
                      });
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDropTarget((prev) =>
                          prev &&
                          prev.type !== 'loose' &&
                          prev.type !== 'todoReorder' &&
                          prev.occurrenceKey === occ.occurrenceKey
                            ? null
                            : prev
                        );
                      }
                    }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      const droppedId =
                        draggingTodoId || e.dataTransfer.getData('text/plain');
                      setDraggingTodoId(null);
                      setDropTarget(null);
                      if (!droppedId) return;
                      await onReassignTodo(droppedId, occ.event.id, null, selectedDate);
                    }}
                    className={`group absolute select-none transition-opacity ${
                      isFocused ? 'rounded-xl ring-2 ring-slate-900 ring-offset-2' : ''
                    } ${
                      isEventDropTarget ? 'rounded-xl ring-2 ring-blue-600 ring-offset-2' : ''
                    } ${isBeingMoved ? 'opacity-35' : occ.isCancelled ? 'opacity-70' : isDimmed ? 'opacity-55' : ''}`}
                    style={{
                      top: topPx,
                      height: isInlineEditing ? 'auto' : heightPx,
                      minHeight: heightPx,
                      left: `calc(${occ.layoutLeftPct}% + 8px)`,
                      width: `calc(${occ.layoutWidthPct}% - 26px)`,
                      zIndex: cardZIndex,
                    }}
                  >
                    <div
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        if (dismissTapRef.current) return;
                        if (
                          isSplitLayout &&
                          effectiveFocusedOccurrenceKey !== null &&
                          effectiveFocusedOccurrenceKey !== occ.occurrenceKey
                        ) {
                          e.stopPropagation();
                          return;
                        }
                        if (
                          (e.target as HTMLElement).closest(
                            'button, input, form, [data-day-popover="true"], [data-no-drag="true"]'
                          )
                        ) {
                          return;
                        }
                        e.stopPropagation();

                        const pointerMins = yToMinutes(e.clientY);
                        const durationMinutes = occ.endMinutes - occ.startMinutes;
                        const offsetMinutes = Math.max(0, pointerMins - occ.startMinutes);

                        if (e.pointerType === 'touch') {
                          const startClientX = e.clientX;
                          const startClientY = e.clientY;
                          const timerId = window.setTimeout(() => {
                            if (
                              pendingTouchMoveRef.current &&
                              !pendingTouchMoveRef.current.activated
                            ) {
                              pendingTouchMoveRef.current.activated = true;
                              moveActiveRef.current = true;
                              try {
                                navigator.vibrate?.(15);
                              } catch {
                                // ignore
                              }
                              const nextMove = {
                                occ,
                                startClientX,
                                startClientY,
                                durationMinutes,
                                offsetMinutes,
                                currentStartMinutes: occ.startMinutes,
                                hasMoved: true,
                              };
                              moveDragRef.current = nextMove;
                              setMoveDrag(nextMove);
                            }
                          }, 260);
                          pendingTouchMoveRef.current = {
                            occ,
                            startClientX,
                            startClientY,
                            durationMinutes,
                            offsetMinutes,
                            timerId,
                            activated: false,
                          };
                          return;
                        }

                        const nextMove = {
                          occ,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          durationMinutes,
                          offsetMinutes,
                          currentStartMinutes: occ.startMinutes,
                          hasMoved: false,
                        };
                        moveDragRef.current = nextMove;
                        setMoveDrag(nextMove);
                      }}
                      onClick={(e) => {
                        if (suppressNextEventClickRef.current) return;
                        if (
                          (e.target as HTMLElement).closest(
                            'button, input, form, [data-day-popover="true"]'
                          )
                        ) {
                          return;
                        }
                        e.stopPropagation();
                        if (isSplitLayout) {
                          onFocusOccurrence(
                            isFocused ? null : occ.occurrenceKey
                          );
                        } else {
                          setMobileOverlayOccKey(occ.occurrenceKey);
                        }
                      }}
                      className={`relative flex w-full cursor-grab flex-col overflow-hidden rounded-xl border shadow-xs transition-shadow hover:shadow-md active:cursor-grabbing ${
                        isInlineEditing
                          ? 'min-h-full shadow-xl ring-2 ring-slate-900/20'
                          : 'h-full'
                      } ${
                        isCompact && !isInlineEditing
                          ? 'justify-center px-2.5 py-0.5'
                          : 'px-3 py-1.5'
                      }`}
                      style={{
                        minHeight: heightPx,
                        backgroundColor: cardSurfaceBg,
                        borderColor: cardSurfaceBorder,
                        color: cardSurfaceText,
                      }}
                    >
                      {/* Row 1: Category dot + inline editable Title + inline meta when compact + action buttons */}
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <div
                          className={`flex min-w-0 flex-1 items-center gap-1.5 ${
                            isCompact && isEditingTime ? 'flex-wrap' : 'overflow-hidden'
                          }`}
                        >
                          {isCompact && (
                            <span
                              onClick={
                                !isSplitLayout
                                  ? undefined
                                  : (e) => {
                                      if (suppressNextEventClickRef.current) return;
                                      e.stopPropagation();
                                      setEditingTimeOccKey(null);
                                      setEditingTitleOccKey(null);
                                      setEditingCatOccKey(
                                        isEditingCat ? null : occ.occurrenceKey
                                      );
                                      setShowInlineColorWheel(false);
                                    }
                              }
                              data-day-popover-trigger={isSplitLayout ? 'true' : undefined}
                              className={`h-2.5 w-2.5 shrink-0 rounded-full border border-white/50 ${
                                isSplitLayout ? 'cursor-pointer' : ''
                              }`}
                              style={{backgroundColor: occ.colorHex}}
                              title={isSplitLayout ? 'Klicken: Kategorie / Farbe ändern' : undefined}
                            />
                          )}

                          {isEditingTitle ? (
                            <input
                              type="text"
                              data-no-drag="true"
                              autoFocus
                              value={editingTitleVal}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setEditingTitleVal(e.target.value)}
                              onBlur={() => void commitTitleEdit()}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void commitTitleEdit();
                                } else if (e.key === 'Escape') {
                                  setEditingTitleOccKey(null);
                                }
                              }}
                              className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500"
                            />
                          ) : (
                            <h3
                              onClick={
                                !isSplitLayout
                                  ? undefined
                                  : (e) => {
                                      if (suppressNextEventClickRef.current) return;
                                      e.stopPropagation();
                                      setEditingTimeOccKey(null);
                                      setEditingCatOccKey(null);
                                      setEditingTitleVal(occ.title);
                                      setEditingTitleOccKey(occ.occurrenceKey);
                                    }
                              }
                              className={`${
                                isSplitLayout ? 'cursor-text ' : ''
                              }truncate text-sm font-semibold leading-tight ${
                                occ.isCancelled ? 'line-through' : ''
                              }`}
                              style={{flex: '0 1 auto', minWidth: 0}}
                              title={isSplitLayout ? 'Klicken: Titel bearbeiten' : undefined}
                            >
                              {occ.title}
                            </h3>
                          )}

                          {isCompact && !isEditingTitle && (
                            <>
                              {isEditingTime ? (
                                <span
                                  data-no-drag="true"
                                  data-day-popover="true"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] text-slate-900 shadow-xs"
                                >
                                  <ClockTimePicker
                                    compact
                                    hideIcon
                                    value={editingStartVal}
                                    onChange={(nextStart) => {
                                      setEditingStartVal(nextStart);
                                      if (nextStart && editingEndVal && editingEndVal > nextStart) {
                                        onMoveOrResize(
                                          occ.event,
                                          occ.originalDate,
                                          dateAndTimeToIso(occ.displayDate, nextStart),
                                          dateAndTimeToIso(occ.displayDate, editingEndVal)
                                        );
                                      }
                                    }}
                                    ariaLabel="Startzeit"
                                    className="!border-slate-300 !px-1.5 !py-0.5 !text-[11px]"
                                  />
                                  <span className="text-slate-400">–</span>
                                  <ClockTimePicker
                                    compact
                                    hideIcon
                                    value={editingEndVal}
                                    onChange={(nextEnd) => {
                                      setEditingEndVal(nextEnd);
                                      if (editingStartVal && nextEnd && nextEnd > editingStartVal) {
                                        onMoveOrResize(
                                          occ.event,
                                          occ.originalDate,
                                          dateAndTimeToIso(occ.displayDate, editingStartVal),
                                          dateAndTimeToIso(occ.displayDate, nextEnd)
                                        );
                                      }
                                    }}
                                    ariaLabel="Endzeit"
                                    className="!border-slate-300 !px-1.5 !py-0.5 !text-[11px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => commitTimeEdit()}
                                    className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                    aria-label="Fertig"
                                  >
                                    <Check className="h-3 w-3" />
                                  </button>
                                </span>
                              ) : (
                                <span
                                  onClick={
                                    !isSplitLayout
                                      ? undefined
                                      : (e) => {
                                          if (suppressNextEventClickRef.current) return;
                                          e.stopPropagation();
                                          setEditingCatOccKey(null);
                                          setEditingTitleOccKey(null);
                                          setEditingStartVal(minutesToTimeStr(occ.startMinutes));
                                          setEditingEndVal(
                                            minutesToTimeStr(occ.endMinutes) === '24:00'
                                              ? '23:59'
                                              : minutesToTimeStr(occ.endMinutes)
                                          );
                                          setEditingTimeOccKey(occ.occurrenceKey);
                                        }
                                  }
                                  data-day-popover-trigger={isSplitLayout ? 'true' : undefined}
                                  className={`font-mono-tabular truncate rounded px-0.5 text-[11px] ${
                                    isSplitLayout ? 'cursor-pointer hover:bg-black/10' : ''
                                  }`}
                                  style={{
                                    color: cardMutedText,
                                    flex: '0 1000 auto',
                                    minWidth: 0,
                                  }}
                                  title={isSplitLayout ? 'Klicken: Uhrzeit ändern' : undefined}
                                >
                                  {minutesToTimeStr(occ.startMinutes)}–
                                  {minutesToTimeStr(endMins)}
                                </span>
                              )}
                              {occ.todos.length > 0 && !isEditingTime && (
                                <span
                                  className="font-mono-tabular truncate text-[11px]"
                                  style={{
                                    color: cardMutedText,
                                    flex: '0 100000 auto',
                                    minWidth: 0,
                                  }}
                                >
                                  · {doneTodoCount}/{occ.todos.length}
                                </span>
                              )}
                            </>
                          )}
                        </div>

                        <div
                          data-no-drag="true"
                          className="flex shrink-0 items-center gap-0.5"
                        >
                          {collapseButtonsToSettings ? (
                            <button
                              type="button"
                              data-day-popover-trigger="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInlineNewTodo(null);
                                setInlineNewSub(null);
                                setAssignPopoverTodoId(null);
                                setEditingTitleOccKey(null);
                                setEditingTimeOccKey(null);
                                setEditingCatOccKey(null);
                                setSettingsMenuOccKey((prev) =>
                                  prev === occ.occurrenceKey ? null : occ.occurrenceKey
                                );
                              }}
                              className={`relative rounded-md p-1 transition-opacity hover:bg-black/15 ${
                                isSettingsOpen
                                  ? 'bg-black/15 opacity-100'
                                  : 'opacity-80 hover:opacity-100'
                              }`}
                              title="Optionen (Untertermin, Anhänge, Wiederholung, Löschen)"
                              aria-label="Termin-Optionen"
                              aria-expanded={isSettingsOpen}
                            >
                              <Settings className="h-3.5 w-3.5" />
                              {(occ.attachments.length > 0 || occ.isRecurring) && (
                                <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-current" />
                              )}
                            </button>
                          ) : (
                            <>
                              {isCompact && (
                                <button
                                  type="button"
                                  data-day-popover-trigger="true"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInlineNewTodo(null);
                                    setAssignPopoverTodoId(null);
                                    setInlineNewSub(
                                      isInlineSubOpen
                                        ? null
                                        : {
                                            occurrenceKey: occ.occurrenceKey,
                                            title: '',
                                            startTime: '',
                                            endTime: '',
                                          }
                                    );
                                  }}
                                  className="rounded-md p-1 opacity-80 hover:bg-black/15 hover:opacity-100"
                                  title="Untertermin anlegen"
                                  aria-label="Untertermin anlegen"
                                >
                                  <ListPlus className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenEventAttachments(occ);
                                }}
                                className={`relative rounded-md p-1 hover:bg-black/15 ${
                                  occ.attachments.length > 0
                                    ? 'opacity-100'
                                    : 'opacity-70 hover:opacity-100'
                                }`}
                                title="Anhänge & Links verwalten"
                                aria-label="Anhänge & Links"
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenEventRecurrence(occ);
                                }}
                                className={`rounded-md p-1 hover:bg-black/15 ${
                                  occ.isRecurring ? 'opacity-100' : 'opacity-70 hover:opacity-100'
                                }`}
                                title="Wiederholung einstellen"
                                aria-label="Wiederholung"
                              >
                                <Repeat className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRequestDeleteEvent(occ);
                                }}
                                className="rounded-md p-1 opacity-70 hover:bg-red-500/20 hover:opacity-100"
                                title="Als ausgefallen markieren oder löschen"
                                aria-label="Termin entfernen"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Row 2: Time (single-click edit), category (single-click edit) & + Untertermin */}
                      {!isCompact && (
                        <div className="mt-0.5 flex flex-col items-start">
                          <div className="flex w-full items-center justify-between gap-2">
                            <div
                              className="flex min-w-0 flex-wrap items-center gap-1 text-[11px]"
                              style={{color: cardMutedText}}
                            >
                              {isEditingTime ? (
                                <span
                                  data-no-drag="true"
                                  data-day-popover="true"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] text-slate-900 shadow-xs"
                                >
                                  <ClockTimePicker
                                    compact
                                    hideIcon
                                    value={editingStartVal}
                                    onChange={(nextStart) => {
                                      setEditingStartVal(nextStart);
                                      if (nextStart && editingEndVal && editingEndVal > nextStart) {
                                        onMoveOrResize(
                                          occ.event,
                                          occ.originalDate,
                                          dateAndTimeToIso(occ.displayDate, nextStart),
                                          dateAndTimeToIso(occ.displayDate, editingEndVal)
                                        );
                                      }
                                    }}
                                    ariaLabel="Startzeit"
                                    className="!border-slate-300 !px-1.5 !py-0.5 !text-[11px]"
                                  />
                                  <span className="text-slate-400">–</span>
                                  <ClockTimePicker
                                    compact
                                    hideIcon
                                    value={editingEndVal}
                                    onChange={(nextEnd) => {
                                      setEditingEndVal(nextEnd);
                                      if (editingStartVal && nextEnd && nextEnd > editingStartVal) {
                                        onMoveOrResize(
                                          occ.event,
                                          occ.originalDate,
                                          dateAndTimeToIso(occ.displayDate, editingStartVal),
                                          dateAndTimeToIso(occ.displayDate, nextEnd)
                                        );
                                      }
                                    }}
                                    ariaLabel="Endzeit"
                                    className="!border-slate-300 !px-1.5 !py-0.5 !text-[11px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => commitTimeEdit()}
                                    className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                    aria-label="Fertig"
                                  >
                                    <Check className="h-3 w-3" />
                                  </button>
                                </span>
                              ) : (
                                <span
                                  data-day-popover-trigger={isSplitLayout ? 'true' : undefined}
                                  onClick={
                                    !isSplitLayout
                                      ? undefined
                                      : (e) => {
                                          if (suppressNextEventClickRef.current) return;
                                          e.stopPropagation();
                                          setEditingCatOccKey(null);
                                          setEditingTitleOccKey(null);
                                          setEditingStartVal(minutesToTimeStr(occ.startMinutes));
                                          setEditingEndVal(
                                            minutesToTimeStr(occ.endMinutes) === '24:00'
                                              ? '23:59'
                                              : minutesToTimeStr(occ.endMinutes)
                                          );
                                          setEditingTimeOccKey(occ.occurrenceKey);
                                        }
                                  }
                                  className={`font-mono-tabular rounded px-0.5 ${
                                    isSplitLayout ? 'cursor-pointer hover:bg-black/10' : ''
                                  }`}
                                  title={isSplitLayout ? 'Klicken: Uhrzeit ändern' : undefined}
                                >
                                  {minutesToTimeStr(occ.startMinutes)}–
                                  {minutesToTimeStr(endMins)}
                                </span>
                              )}
                              <span>·</span>
                              <span
                                data-day-popover-trigger={isSplitLayout ? 'true' : undefined}
                                onClick={
                                  !isSplitLayout
                                    ? undefined
                                    : (e) => {
                                        if (suppressNextEventClickRef.current) return;
                                        e.stopPropagation();
                                        setEditingTimeOccKey(null);
                                        setEditingTitleOccKey(null);
                                        setEditingCatOccKey(
                                          isEditingCat ? null : occ.occurrenceKey
                                        );
                                        setShowInlineColorWheel(false);
                                      }
                                }
                                className={`inline-flex items-center gap-1 rounded px-0.5 ${
                                  isSplitLayout ? 'cursor-pointer hover:bg-black/10' : ''
                                }`}
                                title={
                                  isSplitLayout ? 'Klicken: Kategorie / Farbe ändern' : undefined
                                }
                              >
                                <span
                                  className="h-2 w-2 rounded-full border border-white/40"
                                  style={{backgroundColor: occ.colorHex}}
                                />
                                <span className="truncate">
                                  {occ.categoryName || 'Kategorie'}
                                </span>
                              </span>
                              {occ.todos.length > 0 && (
                                <span className="font-mono-tabular">
                                  · {doneTodoCount}/{occ.todos.length}
                                </span>
                              )}
                              {occ.isCancelled && <span>· Ausgefallen</span>}
                            </div>
                            {heightPx < 60 && !collapseButtonsToSettings && (
                              <button
                                type="button"
                                data-day-popover-trigger="true"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInlineNewTodo(null);
                                  setAssignPopoverTodoId(null);
                                  setInlineNewSub(
                                    isInlineSubOpen
                                      ? null
                                      : {
                                          occurrenceKey: occ.occurrenceKey,
                                          title: '',
                                          startTime: '',
                                          endTime: '',
                                        }
                                  );
                                }}
                                className="shrink-0 rounded p-0.5 opacity-80 hover:bg-black/15 hover:opacity-100"
                                title="Untertermin anlegen"
                                aria-label="Untertermin anlegen"
                              >
                                <ListPlus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          {heightPx >= 60 && (
                            <button
                              type="button"
                              data-day-popover-trigger="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInlineNewTodo(null);
                                setAssignPopoverTodoId(null);
                                setInlineNewSub(
                                  isInlineSubOpen
                                    ? null
                                    : {
                                        occurrenceKey: occ.occurrenceKey,
                                        title: '',
                                        startTime: '',
                                        endTime: '',
                                      }
                                );
                              }}
                              className="mt-0.5 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] opacity-80 hover:bg-black/15 hover:opacity-100"
                              style={{color: cardMutedText}}
                              title="Untertermin unter Uhrzeit anlegen"
                              aria-label="Untertermin anlegen"
                            >
                              <ListPlus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}

                      {/* Inline Category & Color Picker directly inside the event card */}
                      {isEditingCat && (
                        <div
                          data-no-drag="true"
                          data-day-popover="true"
                          onClick={(e) => e.stopPropagation()}
                          className="mt-1.5 rounded-lg border border-black/15 bg-black/10 p-2 text-xs"
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold opacity-90">
                              Kategorie &amp; Farbe
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setShowInlineColorWheel((v) => !v)}
                                className="rounded p-1 hover:bg-black/15"
                                title="Farbenrad"
                              >
                                <Palette className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCatOccKey(null);
                                  setShowInlineColorWheel(false);
                                }}
                                className="rounded p-0.5 hover:bg-black/15"
                                aria-label="Schließen"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {categories.map((cat) => {
                              const active =
                                occ.event.category_id === cat.id && !occ.event.custom_color;
                              return (
                                <button
                                  key={cat.id}
                                  type="button"
                                  onClick={async () => {
                                    await onUpdateEventDetails(occ, {
                                      category_id: cat.id,
                                      custom_color: null,
                                    });
                                    setEditingCatOccKey(null);
                                    setShowInlineColorWheel(false);
                                  }}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                                    active
                                      ? 'border-slate-900 bg-slate-900 text-white'
                                      : 'border-white/50 bg-white/90 text-slate-900 hover:bg-white'
                                  }`}
                                >
                                  <span
                                    className="h-2.5 w-2.5 rounded-full"
                                    style={{backgroundColor: cat.color}}
                                  />
                                  <span>{cat.name}</span>
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={async () => {
                                await onUpdateEventDetails(occ, {
                                  category_id: null,
                                  custom_color: null,
                                });
                                setEditingCatOccKey(null);
                              }}
                              className="rounded-md border border-white/50 bg-white/85 px-2 py-1 text-[11px] text-slate-800 hover:bg-white"
                            >
                              Keine
                            </button>
                          </div>
                          {showInlineColorWheel && (
                            <div className="mt-2 flex justify-center rounded-md bg-white/95 p-2">
                              <ColorWheel
                                value={occ.event.custom_color || occ.colorHex}
                                onChange={(hex) =>
                                  void onUpdateEventDetails(occ, {
                                    category_id: null,
                                    custom_color: hex,
                                  })
                                }
                                size={124}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Sub-Event Creation directly at sub-events position inside spacious cards */}
                      {heightPx >= 115 && renderInlineSubForm(true)}

                      {/* Sub-events inside block */}
                      {occ.subEvents.length > 0 && heightPx >= 64 && (
                        <div className="mt-1.5 space-y-1 overflow-y-auto pr-1">
                          {occ.subEvents.map((se) => {
                            const isSubDrop =
                              dropTarget?.type === 'sub' &&
                              dropTarget.occurrenceKey === occ.occurrenceKey &&
                              dropTarget.subEventId === se.id;
                            return (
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
                                onDragOver={(e) => {
                                  if (!draggingTodoId) return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setDropTarget({
                                    type: 'sub',
                                    occurrenceKey: occ.occurrenceKey,
                                    eventId: occ.event.id,
                                    subEventId: se.id,
                                  });
                                }}
                                onDrop={async (e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const droppedId =
                                    draggingTodoId ||
                                    e.dataTransfer.getData('text/plain');
                                  setDraggingTodoId(null);
                                  setDropTarget(null);
                                  if (!droppedId) return;
                                  await onReassignTodo(
                                    droppedId,
                                    occ.event.id,
                                    se.id,
                                    selectedDate
                                  );
                                }}
                                className={`flex flex-col gap-1 rounded-md px-2 py-1 text-xs transition-all ${
                                  isSubDrop ? 'ring-2 ring-white bg-black/25' : ''
                                }`}
                                style={{backgroundColor: theme.subEventBg}}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  {editingSubEventId === se.id ? (
                                    <input
                                      type="text"
                                      autoFocus
                                      value={editingSubEventTitle}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => setEditingSubEventTitle(e.target.value)}
                                      onBlur={async () => {
                                        const clean = editingSubEventTitle.trim();
                                        setEditingSubEventId(null);
                                        if (clean && clean !== se.title && onUpdateSubEvent) {
                                          await onUpdateSubEvent(se.id, {title: clean});
                                        }
                                      }}
                                      onKeyDown={async (e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          const clean = editingSubEventTitle.trim();
                                          setEditingSubEventId(null);
                                          if (clean && clean !== se.title && onUpdateSubEvent) {
                                            await onUpdateSubEvent(se.id, {title: clean});
                                          }
                                        } else if (e.key === 'Escape') {
                                          setEditingSubEventId(null);
                                        }
                                      }}
                                      className="min-w-0 flex-1 rounded border border-blue-400 bg-white px-1.5 py-0.5 text-xs font-medium text-slate-900 outline-none"
                                    />
                                  ) : (
                                    <span
                                      onDoubleClick={(e) => {
                                        if (!onUpdateSubEvent) return;
                                        e.stopPropagation();
                                        setEditingSubEventId(se.id);
                                        setEditingSubEventTitle(se.title);
                                      }}
                                      className="truncate font-medium cursor-text"
                                      title="Doppelklick: Untertermin umbenennen"
                                    >
                                      {se.title}
                                    </span>
                                  )}

                                  {se.start_time || se.end_time ? (
                                    <span
                                      data-day-popover-trigger="true"
                                      onDoubleClick={(e) => {
                                        if (!onUpdateSubEvent) return;
                                        e.stopPropagation();
                                        setEditingSubEventTimeId((prev) =>
                                          prev === se.id ? null : se.id
                                        );
                                      }}
                                      className="font-mono-tabular shrink-0 cursor-pointer rounded px-1 text-[10px] opacity-85 hover:bg-black/10"
                                      title="Doppelklick: Uhrzeit ändern"
                                    >
                                      {se.start_time || ''}
                                      {se.start_time && se.end_time ? '–' : ''}
                                      {se.end_time || ''}
                                    </span>
                                  ) : (
                                    onUpdateSubEvent && (
                                      <button
                                        type="button"
                                        data-day-popover-trigger="true"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingSubEventTimeId((prev) =>
                                            prev === se.id ? null : se.id
                                          );
                                        }}
                                        className="shrink-0 rounded px-1 text-[10px] opacity-0 transition-opacity hover:bg-black/10 group-hover:opacity-75"
                                        title="Uhrzeit für Untertermin festlegen"
                                      >
                                        + Zeit
                                      </button>
                                    )
                                  )}
                                </div>

                                {editingSubEventTimeId === se.id && onUpdateSubEvent && (
                                  <div
                                    data-day-popover="true"
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex items-center gap-1 rounded-md bg-white/95 p-1 text-slate-900 shadow-xs"
                                  >
                                    <ClockTimePicker
                                      compact
                                      allowEmpty
                                      value={se.start_time || ''}
                                      onChange={(val) =>
                                        void onUpdateSubEvent(se.id, {start_time: val || null})
                                      }
                                      ariaLabel="Startzeit Untertermin"
                                      className="flex-1"
                                    />
                                    <span className="text-slate-400">–</span>
                                    <ClockTimePicker
                                      compact
                                      allowEmpty
                                      value={se.end_time || ''}
                                      onChange={(val) =>
                                        void onUpdateSubEvent(se.id, {end_time: val || null})
                                      }
                                      ariaLabel="Endzeit Untertermin"
                                      className="flex-1"
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Bottom Resize Handle (touch requires long-press so scrolling never accidentally resizes) */}
                      <div
                        data-no-drag="true"
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          if (dismissTapRef.current) return;
                          e.stopPropagation();
                          if (e.pointerType === 'touch') {
                            const startClientX = e.clientX;
                            const startClientY = e.clientY;
                            const timerId = window.setTimeout(() => {
                              if (
                                pendingTouchResizeRef.current &&
                                !pendingTouchResizeRef.current.activated
                              ) {
                                pendingTouchResizeRef.current.activated = true;
                                resizeActiveRef.current = true;
                                try {
                                  navigator.vibrate?.(15);
                                } catch {
                                  // ignore
                                }
                                const nextResize = {occ, endMinutes: occ.endMinutes};
                                resizeDragRef.current = nextResize;
                                setResizeDrag(nextResize);
                              }
                            }, 320);
                            pendingTouchResizeRef.current = {
                              occ,
                              startClientX,
                              startClientY,
                              timerId,
                              activated: false,
                            };
                            return;
                          }
                          const nextResize = {occ, endMinutes: occ.endMinutes};
                          resizeDragRef.current = nextResize;
                          setResizeDrag(nextResize);
                        }}
                        className={`absolute bottom-0 left-0 right-0 h-2.5 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100 ${
                          resizeDrag?.occ.occurrenceKey === occ.occurrenceKey
                            ? 'touch-none'
                            : ''
                        }`}
                        title="Länge anpassen (am Handy gedrückt halten und ziehen)"
                      >
                        <div className="mx-auto mt-1 h-0.5 w-8 rounded-full bg-current opacity-60" />
                      </div>
                    </div>

                    {/* Settings Dropdown Menu for compact / narrow event cards */}
                    {isSettingsOpen && (
                      <div
                        data-no-drag="true"
                        data-day-popover="true"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute z-50 w-48 rounded-xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-2xl ${
                          occ.layoutLeftPct < 35 && occ.layoutWidthPct < 45
                            ? 'left-0'
                            : 'right-0'
                        } ${
                          topPx + 185 > 24 * hourHeight
                            ? 'bottom-full mb-1'
                            : 'top-full mt-1'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsMenuOccKey(null);
                            setInlineNewTodo(null);
                            setAssignPopoverTodoId(null);
                            setInlineNewSub({
                              occurrenceKey: occ.occurrenceKey,
                              title: '',
                              startTime: '',
                              endTime: '',
                            });
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <ListPlus className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          <span>Untertermin anlegen</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsMenuOccKey(null);
                            onOpenEventAttachments(occ);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <span className="flex items-center gap-2">
                            <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                            <span>Anhänge &amp; Links</span>
                          </span>
                          {occ.attachments.length > 0 && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              {occ.attachments.length}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsMenuOccKey(null);
                            onOpenEventRecurrence(occ);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium hover:bg-slate-100 ${
                            occ.isRecurring ? 'text-blue-600' : 'text-slate-700'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Repeat className="h-3.5 w-3.5 shrink-0" />
                            <span>Wiederholung</span>
                          </span>
                          {occ.isRecurring && (
                            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600">
                              Aktiv
                            </span>
                          )}
                        </button>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsMenuOccKey(null);
                            onRequestDeleteEvent(occ);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Termin entfernen</span>
                        </button>
                      </div>
                    )}

                    {/* Inline Sub-Event Form anchored directly within event width when card is compact */}
                    {heightPx < 115 && renderInlineSubForm(false)}

                    {/* Right-Edge Tabs + Quick-Add "+" Button (register-style overlap without shrinking) */}
                    <div
                      className="absolute -right-3.5 z-20 flex flex-col"
                      style={{top: tabPacking.topOffsetPx}}
                    >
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
                              backgroundColor: isCollapsed
                                ? darkMode
                                  ? '#334155'
                                  : '#E2E8F0'
                                : theme.lightBg,
                              borderColor: theme.surfaceBorder,
                              color: isCollapsed
                                ? darkMode
                                  ? '#CBD5E1'
                                  : '#64748B'
                                : theme.lightText,
                              height: tabPacking.tabHeight,
                              marginTop: idx === 0 ? 0 : tabPacking.marginTopPx,
                              zIndex: idx + 1,
                            }}
                            className={`relative flex w-5 justify-center rounded-r-md border text-[10px] font-bold transition-transform hover:z-30 hover:translate-x-0.5 ${
                              tabPacking.isOverlapping
                                ? 'items-start pt-[2px] shadow-[0_-1px_2px_rgba(0,0,0,0.14)]'
                                : 'items-center shadow-xs'
                            }`}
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

                      <button
                        type="button"
                        data-day-popover-trigger="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInlineNewSub(null);
                          setAssignPopoverTodoId(null);
                          if (!isSplitLayout) {
                            setMobileOverlayOccKey(occ.occurrenceKey);
                            setMobileQuickTitle('');
                            setMobileQuickSubId('');
                            return;
                          }
                          if (isInlineTodoOpen) {
                            setInlineNewTodo(null);
                          } else {
                            onFocusOccurrence(occ.occurrenceKey);
                            setInlineNewTodo({
                              occurrenceKey: occ.occurrenceKey,
                              subEventId: '',
                              title: '',
                            });
                          }
                        }}
                        style={{
                          backgroundColor: isInlineTodoOpen
                            ? theme.base
                            : darkMode
                            ? '#1E293B'
                            : '#FFFFFF',
                          borderColor: theme.surfaceBorder,
                          color: isInlineTodoOpen
                            ? theme.surfaceText
                            : darkMode
                            ? theme.lightBg
                            : theme.lightText,
                          height: tabPacking.tabHeight,
                          marginTop: tabItems.length > 0 ? tabPacking.marginTopPx : 0,
                          zIndex: tabItems.length + 1,
                        }}
                        className={`relative flex w-5 items-center justify-center rounded-r-md border text-[10px] font-bold transition-transform hover:z-30 hover:translate-x-0.5 ${
                          tabPacking.isOverlapping
                            ? 'shadow-[0_-1px_2px_rgba(0,0,0,0.14)]'
                            : 'shadow-xs'
                        }`}
                        title="Neues To-Do direkt rechts in der Liste anlegen"
                        aria-label="To-Do hinzufügen"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Animated Priority-Sorted Event Cards with Collapsed Done To-Dos */}
        {isSplitLayout && (
          <div
            ref={rightColumnRef}
            onWheel={() => {
              manualRightScrollUntilRef.current = performance.now() + 1500;
            }}
            onTouchStart={() => {
              manualRightScrollUntilRef.current = performance.now() + 1500;
            }}
            onPointerDown={() => {
              manualRightScrollUntilRef.current = performance.now() + 1500;
            }}
            onClick={(e) => {
              if (
                (e.target as HTMLElement).closest(
                  'button, input, select, a, [data-day-popover="true"], [data-todo-card="true"]'
                )
              ) {
                return;
              }
              onFocusOccurrence(null);
            }}
            className="relative flex-1 overflow-y-auto bg-slate-50/40 p-4 pb-24 pl-8 lg:p-6 lg:pb-28 lg:pl-12"
          >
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

            {(() => {
              if (visibleGroups.length === 0) {
                return (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-400">
                    Keine eingeblendeten To-Dos oder Anhänge für die Termine dieses Tages.
                  </div>
                );
              }

              const renderTodoCard = (
                occ: EventOccurrence,
                subMap: Map<string, {id: string; title: string}>,
                todo: TodoItem,
                idxInSubset: number,
                openTodos: TodoItem[],
                doneTodos: TodoItem[],
                done: boolean
              ) => {
                const theme = computeEventTheme(occ.colorHex);
                const isDimmed =
                  effectiveFocusedOccurrenceKey !== null &&
                  effectiveFocusedOccurrenceKey !== occ.occurrenceKey;
                const isBeingDragged = draggingTodoId === todo.id;
                const isExpanded = expandedTodoIds.has(todo.id);
                const subtasks = todo.subtasks || [];
                const isRecurringContext = Boolean(occ.isRecurring && !todo.due_date);
                const doneSubCount = subtasks.filter((st) =>
                  isSubtaskCompletedOnDate(st, selectedDate, isRecurringContext)
                ).length;
                const prioMeta = getPriorityMeta(todo.priority);
                const subTitle = todo.sub_event_id
                  ? subMap.get(todo.sub_event_id)?.title || null
                  : null;
                const reorderDropPos =
                  dropTarget?.type === 'todoReorder' &&
                  dropTarget.targetTodoId === todo.id
                    ? dropTarget.position
                    : null;
                const isRecent = recentlyMovedTodoId === todo.id;

                return (
                  <motion.div
                    layout
                    transition={{type: 'spring', stiffness: 420, damping: 32}}
                    onLayoutAnimationComplete={() => scheduleLinesSync(120)}
                    key={todo.id}
                  >
                    <div
                      data-todo-card="true"
                      draggable={!done}
                      onDragStart={(e) => {
                        clearTodoTitleLongPress();
                        setDraggingTodoId(todo.id);
                        e.dataTransfer.setData('text/plain', todo.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (done || !draggingTodoId || draggingTodoId === todo.id) return;
                        const draggedTodo = allTodos.find((t) => t.id === draggingTodoId);
                        if (draggedTodo && draggedTodo.event_id === occ.event.id) {
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pos =
                            e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                          setDropTarget({
                            type: 'todoReorder',
                            targetTodoId: todo.id,
                            eventId: occ.event.id,
                            position: pos,
                          });
                        }
                      }}
                      onDrop={async (e) => {
                        if (done || !draggingTodoId || draggingTodoId === todo.id) return;
                        const draggedTodo = allTodos.find((t) => t.id === draggingTodoId);
                        if (draggedTodo && draggedTodo.event_id === occ.event.id) {
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pos =
                            e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                          const draggedId = draggingTodoId;
                          setDraggingTodoId(null);
                          setDropTarget(null);
                          const res = computeDropReorderWithPriority(
                            openTodos,
                            draggedId,
                            todo.id,
                            pos
                          );
                          if (res) {
                            markRecentlyMoved(draggedId);
                            const fullIds = [
                              ...res.orderedIds,
                              ...doneTodos.map((d) => d.id),
                            ];
                            await onReorderEventTodos(fullIds, res.priorityUpdates);
                          }
                        }
                      }}
                      onDragEnd={() => {
                        setDraggingTodoId(null);
                        setDropTarget(null);
                      }}
                      ref={(el) => {
                        if (el) cardRefs.current.set(todo.id, el);
                        else cardRefs.current.delete(todo.id);
                      }}
                      onClickCapture={(e) => {
                        if (isDimmed) {
                          e.preventDefault();
                          e.stopPropagation();
                          onFocusOccurrence(null);
                        }
                      }}
                      style={{
                        backgroundColor: theme.lightBg,
                        borderColor: isRecent ? '#2563EB' : theme.lightBorder,
                        color: theme.lightText,
                      }}
                      className={`relative z-20 rounded-xl border px-3 py-2 transition-all ${
                        !done ? 'cursor-grab active:cursor-grabbing' : ''
                      } ${
                        reorderDropPos === 'before'
                          ? 'border-t-4 border-t-blue-600'
                          : reorderDropPos === 'after'
                            ? 'border-b-4 border-b-blue-600'
                            : ''
                      } ${isRecent ? 'ring-2 ring-blue-500 ring-offset-1 shadow-md' : ''} ${
                        isBeingDragged
                          ? 'opacity-45'
                          : isDimmed
                            ? 'opacity-45'
                            : 'shadow-2xs'
                      }`}
                    >
                    <div className="space-y-1.5">
                      {/* Row 1: Full-width Title (wraps cleanly above buttons) */}
                      <div className="flex items-start gap-2">
                        {!done && <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-35" />}
                        <button
                          type="button"
                          onClick={() => onToggleTodo(todo.id, selectedDate)}
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            done
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-current/40 bg-white/80'
                          }`}
                          aria-label="Abhaken"
                        >
                          {done && <Check className="h-3 w-3" />}
                        </button>

                        {/* Clicking title opens/collapses subtasks; long-press or double-click renames */}
                        {editingTodoId === todo.id ? (
                          <div className="min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              autoFocus
                              value={editingTodoTitle}
                              onChange={(e) => setEditingTodoTitle(e.target.value)}
                              onBlur={async () => {
                                const clean = editingTodoTitle.trim();
                                setEditingTodoId(null);
                                if (clean && clean !== todo.title) {
                                  await onUpdateTodoFields(todo.id, {title: clean});
                                }
                              }}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const clean = editingTodoTitle.trim();
                                  setEditingTodoId(null);
                                  if (clean && clean !== todo.title) {
                                    await onUpdateTodoFields(todo.id, {title: clean});
                                  }
                                } else if (e.key === 'Escape') {
                                  setEditingTodoId(null);
                                }
                              }}
                              className="w-full rounded border border-blue-400 bg-white px-2 py-0.5 text-xs font-medium text-slate-900 outline-none"
                            />
                          </div>
                        ) : (
                          <div
                            onClick={() => {
                              if (suppressTodoExpandIdRef.current === todo.id) {
                                suppressTodoExpandIdRef.current = null;
                                return;
                              }
                              toggleTodoExpand(todo.id);
                            }}
                            onPointerDown={(e) => startTodoTitleLongPress(e, todo)}
                            onPointerMove={moveTodoTitleLongPress}
                            onPointerUp={clearTodoTitleLongPress}
                            onPointerCancel={clearTodoTitleLongPress}
                            onContextMenu={(e) => {
                              if (suppressTodoExpandIdRef.current === todo.id) {
                                e.preventDefault();
                              }
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setEditingTodoId(todo.id);
                              setEditingTodoTitle(todo.title);
                            }}
                            className="min-w-0 flex-1 cursor-pointer select-none text-left sm:select-auto"
                            title="Klicken: Unteraufgaben · Gedrückt halten oder Doppelklick: Umbenennen"
                          >
                            <div className="flex items-start gap-1.5">
                              <span
                                className={`min-w-0 flex-1 break-words text-xs font-medium leading-snug ${
                                  done ? 'line-through opacity-55' : ''
                                }`}
                              >
                                {todo.title}
                              </span>
                              {isExpanded ? (
                                <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
                              ) : (
                                <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-45" />
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Row 2: Metadata + Action Buttons on new row below title */}
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pl-6">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10px] opacity-80">
                          <span className="truncate">{occ.title}</span>
                          {subTitle && <span className="truncate">· {subTitle}</span>}
                          {prioMeta.shortLabel && (
                            <span className="font-semibold">
                              · Prio: {prioMeta.shortLabel}
                            </span>
                          )}
                          {subtasks.length > 0 && (
                            <span className="font-mono-tabular inline-flex items-center gap-0.5 font-semibold">
                              · <ListChecks className="inline h-3 w-3" /> {doneSubCount} von{' '}
                              {subtasks.length} abgeschlossen
                            </span>
                          )}
                        </div>

                        <div className="ml-auto flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateTodoFields(todo.id, {is_starred: !todo.is_starred})
                            }
                            className={`rounded p-1 transition-colors ${
                              todo.is_starred
                                ? 'text-amber-500 hover:bg-amber-500/15'
                                : 'opacity-45 hover:bg-black/10 hover:text-amber-500 hover:opacity-100'
                            }`}
                            title={todo.is_starred ? 'Stern entfernen' : 'Mit Stern markieren'}
                            aria-label="Stern umschalten"
                          >
                            <Star
                              className="h-3.5 w-3.5"
                              fill={todo.is_starred ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => void cycleTodoPriority(todo)}
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold opacity-75 hover:bg-black/10 hover:opacity-100"
                            title="Priorität wechseln (Niedrig → Mittel → Hoch)"
                          >
                            {prioMeta.shortLabel}
                          </button>

                          {!done && openTodos.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={idxInSubset === 0}
                                onClick={() =>
                                  void moveTodoWithinEvent(openTodos, doneTodos, todo.id, -1)
                                }
                                className="rounded p-1 opacity-65 hover:bg-black/10 hover:opacity-100 disabled:opacity-20"
                                title="Nach oben verschieben"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idxInSubset === openTodos.length - 1}
                                onClick={() =>
                                  void moveTodoWithinEvent(openTodos, doneTodos, todo.id, 1)
                                }
                                className="rounded p-1 opacity-65 hover:bg-black/10 hover:opacity-100 disabled:opacity-20"
                                title="Nach unten verschieben"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            data-day-popover-trigger="true"
                            onClick={() =>
                              setAssignPopoverTodoId((prev) =>
                                prev === todo.id ? null : todo.id
                              )
                            }
                            className="rounded p-1 opacity-65 hover:bg-black/10 hover:opacity-100"
                            title="Termin oder Untertermin zuweisen"
                            aria-label="Zuweisen"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteTodo(todo.id)}
                            className="rounded p-1 opacity-65 hover:bg-red-500/15 hover:text-red-700 hover:opacity-100"
                            title="To-Do direkt löschen"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleCollapseItem(todo.id)}
                            className="rounded p-1 opacity-60 hover:bg-black/10 hover:opacity-100"
                            title="Ausblenden (Reiter)"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {renderSubtasksSection(todo, isRecurringContext)}
                      {renderAssignPopover(todo)}
                    </div>
                  </motion.div>
                );
              };

              return (
                <div className="space-y-3">
                  {visibleGroups.map(
                    ({
                      occ,
                      subMap,
                      openTodos,
                      doneTodos,
                      visibleAttachments,
                      isAddingInlineTodo,
                    }) => {
                      const theme = computeEventTheme(occ.colorHex);
                      const isDimmed =
                        effectiveFocusedOccurrenceKey !== null &&
                        effectiveFocusedOccurrenceKey !== occ.occurrenceKey;
                      const isDoneExpanded = expandedDoneEventKeys.has(occ.occurrenceKey);
                      const showTierDividers =
                        openTodos.length > 0 &&
                        (new Set(openTodos.map((t) => normalizeTodoPriority(t.priority))).size >
                          1 ||
                          normalizeTodoPriority(openTodos[0].priority) > 1);

                      return (
                        <div
                          key={occ.occurrenceKey}
                          ref={(el) => {
                            if (el) groupRefs.current.set(occ.occurrenceKey, el);
                            else groupRefs.current.delete(occ.occurrenceKey);
                          }}
                          className="space-y-2"
                        >
                          {/* Inline New To-Do Card Directly in Right Column */}
                          {isAddingInlineTodo && inlineNewTodo && (
                            <form
                              data-day-popover="true"
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const clean = inlineNewTodo.title.trim();
                                if (!clean) return;
                                const subId = inlineNewTodo.subEventId || null;
                                inlineNewTodoRef.current = null;
                                setInlineNewTodo(null);
                                await onCreateEventTodo(occ.event.id, subId, clean);
                              }}
                              className="relative z-20 space-y-2 rounded-xl border-2 border-blue-500 bg-white p-3 shadow-sm"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="truncate text-xs font-semibold"
                                  style={{color: theme.lightText}}
                                >
                                  Neues To-Do für {occ.title}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    inlineNewTodoRef.current = null;
                                    setInlineNewTodo(null);
                                  }}
                                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                  title="Verwerfen"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  autoFocus
                                  value={inlineNewTodo.title}
                                  onChange={(e) =>
                                    setInlineNewTodo((prev) =>
                                      prev ? {...prev, title: e.target.value} : prev
                                    )
                                  }
                                  placeholder="Neues To-Do eingeben (Enter oder wegklicken speichert)..."
                                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                />
                              </div>
                              {occ.subEvents.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setInlineNewTodo((prev) =>
                                        prev ? {...prev, subEventId: ''} : prev
                                      )
                                    }
                                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                      inlineNewTodo.subEventId === ''
                                        ? 'border-slate-900 bg-slate-900 text-white'
                                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    Haupttermin
                                  </button>
                                  {occ.subEvents.map((se) => (
                                    <button
                                      key={se.id}
                                      type="button"
                                      onClick={() =>
                                        setInlineNewTodo((prev) =>
                                          prev ? {...prev, subEventId: se.id} : prev
                                        )
                                      }
                                      className={`max-w-full truncate rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                        inlineNewTodo.subEventId === se.id
                                          ? 'border-slate-900 bg-slate-900 text-white'
                                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      {se.title}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </form>
                          )}

                          {openTodos.map((todo, idx) => {
                            const curPrio = normalizeTodoPriority(todo.priority);
                            const prevPrio =
                              idx > 0 ? normalizeTodoPriority(openTodos[idx - 1].priority) : null;
                            const isTierBoundary =
                              showTierDividers && (idx === 0 || prevPrio !== curPrio);
                            const prioTierMeta = getPriorityMeta(curPrio);

                            return (
                              <React.Fragment key={todo.id}>
                                {isTierBoundary && (
                                  <div className="flex items-center gap-2 pt-1">
                                    <div className="h-px flex-1 bg-slate-200" />
                                    <span
                                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${prioTierMeta.className}`}
                                    >
                                      Priorität: {prioTierMeta.shortLabel}
                                    </span>
                                    <div className="h-px flex-1 bg-slate-200" />
                                  </div>
                                )}
                                {renderTodoCard(
                                  occ,
                                  subMap,
                                  todo,
                                  idx,
                                  openTodos,
                                  doneTodos,
                                  false
                                )}
                              </React.Fragment>
                            );
                          })}

                          {doneTodos.length > 0 && (
                            <div
                              onClickCapture={(e) => {
                                if (isDimmed) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  onFocusOccurrence(null);
                                }
                              }}
                              className={`relative z-20 rounded-xl border border-slate-200/90 bg-white/85 transition-opacity ${
                                isDimmed ? 'opacity-45' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleDoneGroup(occ.occurrenceKey)}
                                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs font-medium text-slate-500 hover:text-slate-800"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  {isDoneExpanded ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                  <span>Erledigte To-Dos ({doneTodos.length})</span>
                                  <span className="text-[11px] text-slate-400">
                                    · {occ.title}
                                  </span>
                                </span>
                              </button>
                              {isDoneExpanded && (
                                <div className="space-y-2 border-t border-slate-100 p-2">
                                  {doneTodos.map((todo, idx) =>
                                    renderTodoCard(
                                      occ,
                                      subMap,
                                      todo,
                                      idx,
                                      openTodos,
                                      doneTodos,
                                      true
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {visibleAttachments.map((att) => {
                            const subTitle = att.sub_event_id
                              ? subMap.get(att.sub_event_id)?.title || null
                              : null;
                            return (
                              <div
                                key={att.id}
                                ref={(el) => {
                                  if (el) cardRefs.current.set(att.id, el);
                                  else cardRefs.current.delete(att.id);
                                }}
                                onClickCapture={(e) => {
                                  if (isDimmed) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onFocusOccurrence(null);
                                  }
                                }}
                                style={{
                                  backgroundColor: theme.lightBg,
                                  borderColor: theme.lightBorder,
                                  color: theme.lightText,
                                }}
                                className={`relative z-20 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-opacity ${
                                  isDimmed ? 'opacity-45' : 'shadow-2xs'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => onOpenAttachment(att)}
                                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                                >
                                  {att.type === 'link' ? (
                                    <Link2 className="h-4 w-4 shrink-0" />
                                  ) : (
                                    <FileText className="h-4 w-4 shrink-0" />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-xs font-medium underline-offset-2 hover:underline">
                                      {att.title}
                                    </div>
                                    <div className="truncate text-[10px] opacity-75">
                                      {occ.title}
                                      {subTitle ? ` · ${subTitle}` : ''}
                                    </div>
                                  </div>
                                  <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-75" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleCollapseItem(att.id)}
                                  className="rounded p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100"
                                  title="Einklappen"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      );
                    }
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Mobile Portrait Overlay for Event To-Dos, Inline Editing & Attachments */}
      {!isSplitLayout && mobileOverlayOcc && (
        <div
          data-day-popover="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs"
          onPointerDown={(e) => {
            e.stopPropagation();
            mobileBackdropDownRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget && mobileBackdropDownRef.current) {
              mobileBackdropDownRef.current = false;
              triggerSuppressEventClick();
              setMobileOverlayOccKey(null);
            }
          }}
        >
          <div
            data-day-popover="true"
            style={mobileOverlayDrag.dragStyle}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-3xl bg-white p-5 pb-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              onPointerDown={mobileOverlayDrag.onDragHandlePointerDown}
              className="-mx-5 -mt-5 mb-3 flex cursor-grab touch-none justify-center pt-3 pb-2 select-none active:cursor-grabbing"
            >
              <div className="h-1.5 w-10 rounded-full bg-slate-200" />
            </div>
            {(() => {
              const theme = computeEventTheme(mobileOverlayOcc.colorHex);
              const subMap = new Map(mobileOverlayOcc.subEvents.map((s) => [s.id, s]));
              const openMobileTodos = mobileOverlayOcc.todos
                .filter((t) => !isTodoCompletedOnDate(completions, t.id, selectedDate))
                .sort(compareTodosByPriority);
              const doneMobileTodos = mobileOverlayOcc.todos
                .filter((t) => isTodoCompletedOnDate(completions, t.id, selectedDate))
                .sort(compareTodosByPriority);
              const isMobileDoneExpanded = expandedDoneEventKeys.has(
                mobileOverlayOcc.occurrenceKey
              );

              const renderMobileTodo = (
                todo: TodoItem,
                tIdx: number,
                done: boolean
              ) => {
                const sub = todo.sub_event_id ? subMap.get(todo.sub_event_id) : null;
                const subtasks = todo.subtasks || [];
                const isRecurringContext = Boolean(
                  mobileOverlayOcc.isRecurring && !todo.due_date
                );
                const doneSub = subtasks.filter((st) =>
                  isSubtaskCompletedOnDate(st, selectedDate, isRecurringContext)
                ).length;
                const prio = getPriorityMeta(todo.priority);
                const isRecent = recentlyMovedTodoId === todo.id;

                return (
                  <motion.div
                    layout
                    transition={{type: 'spring', stiffness: 420, damping: 32}}
                    key={todo.id}
                    style={{
                      backgroundColor: theme.lightBg,
                      borderColor: isRecent ? '#2563EB' : theme.lightBorder,
                      color: theme.lightText,
                    }}
                    className={`rounded-xl border px-3 py-2.5 ${
                      isRecent ? 'ring-2 ring-blue-500 ring-offset-1 shadow-md' : ''
                    }`}
                  >
                    <div className="space-y-1.5">
                      {/* Row 1: Full-width Title (wraps cleanly above buttons) */}
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleTodo(todo.id, selectedDate)}
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                            done
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-current/40 bg-white'
                          }`}
                          aria-label="Abhaken"
                        >
                          {done && <Check className="h-3.5 w-3.5" />}
                        </button>
                        {editingTodoId === todo.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={editingTodoTitle}
                            onChange={(e) => setEditingTodoTitle(e.target.value)}
                            onBlur={async () => {
                              const clean = editingTodoTitle.trim();
                              setEditingTodoId(null);
                              if (clean && clean !== todo.title) {
                                await onUpdateTodoFields(todo.id, {title: clean});
                              }
                            }}
                            onKeyDown={async (e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const clean = editingTodoTitle.trim();
                                setEditingTodoId(null);
                                if (clean && clean !== todo.title) {
                                  await onUpdateTodoFields(todo.id, {title: clean});
                                }
                              } else if (e.key === 'Escape') {
                                setEditingTodoId(null);
                              }
                            }}
                            className="min-w-0 flex-1 rounded border border-blue-400 bg-white px-2 py-0.5 text-sm font-medium text-slate-900 outline-none"
                          />
                        ) : (
                          <div
                            onClick={() => {
                              if (suppressTodoExpandIdRef.current === todo.id) {
                                suppressTodoExpandIdRef.current = null;
                                return;
                              }
                              toggleTodoExpand(todo.id);
                            }}
                            onPointerDown={(e) => startTodoTitleLongPress(e, todo)}
                            onPointerMove={moveTodoTitleLongPress}
                            onPointerUp={clearTodoTitleLongPress}
                            onPointerCancel={clearTodoTitleLongPress}
                            onContextMenu={(e) => {
                              if (suppressTodoExpandIdRef.current === todo.id) {
                                e.preventDefault();
                              }
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setEditingTodoId(todo.id);
                              setEditingTodoTitle(todo.title);
                            }}
                            className="min-w-0 flex-1 cursor-pointer select-none text-left sm:select-auto"
                            title="Klicken: Unteraufgaben · Gedrückt halten: Umbenennen"
                          >
                            <div className="flex items-start gap-1.5">
                              <span
                                className={`min-w-0 flex-1 break-words text-sm font-medium leading-snug ${
                                  done ? 'line-through opacity-55' : ''
                                }`}
                              >
                                {todo.title}
                              </span>
                              {expandedTodoIds.has(todo.id) ? (
                                <ChevronDown className="mt-1 h-3.5 w-3.5 shrink-0 opacity-60" />
                              ) : (
                                <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 opacity-45" />
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Row 2: Metadata + Action Buttons on new row below title */}
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pl-7">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] opacity-75">
                          {sub && <span>Unterbereich: {sub.title}</span>}
                          {prio.shortLabel && <span>Prio: {prio.shortLabel}</span>}
                          {subtasks.length > 0 && (
                            <span className="font-mono-tabular font-semibold">
                              · {doneSub} von {subtasks.length} abgeschlossen
                            </span>
                          )}
                        </div>
                        <div className="ml-auto flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateTodoFields(todo.id, {is_starred: !todo.is_starred})
                            }
                            className={`rounded p-1 transition-colors ${
                              todo.is_starred
                                ? 'text-amber-500 hover:bg-amber-500/15'
                                : 'opacity-45 hover:bg-black/10 hover:text-amber-500 hover:opacity-100'
                            }`}
                            title={todo.is_starred ? 'Stern entfernen' : 'Mit Stern markieren'}
                            aria-label="Stern umschalten"
                          >
                            <Star
                              className="h-3.5 w-3.5"
                              fill={todo.is_starred ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => void cycleTodoPriority(todo)}
                            className="rounded px-1.5 py-1 text-[10px] font-semibold opacity-75 hover:bg-black/10"
                            title="Priorität wechseln (Niedrig → Mittel → Hoch)"
                          >
                            {prio.shortLabel}
                          </button>
                          {!done && openMobileTodos.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={tIdx === 0}
                                onClick={() =>
                                  void moveTodoWithinEvent(
                                    openMobileTodos,
                                    doneMobileTodos,
                                    todo.id,
                                    -1
                                  )
                                }
                                className="rounded p-1 opacity-70 disabled:opacity-20"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={tIdx === openMobileTodos.length - 1}
                                onClick={() =>
                                  void moveTodoWithinEvent(
                                    openMobileTodos,
                                    doneMobileTodos,
                                    todo.id,
                                    1
                                  )
                                }
                                className="rounded p-1 opacity-70 disabled:opacity-20"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            data-day-popover-trigger="true"
                            onClick={() =>
                              setAssignPopoverTodoId((prev) =>
                                prev === todo.id ? null : todo.id
                              )
                            }
                            className="shrink-0 rounded-lg p-1.5 opacity-70 hover:bg-black/10 hover:opacity-100"
                            title="Termin oder Untertermin zuweisen"
                            aria-label="Zuweisen"
                          >
                            <ArrowRightLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteTodo(todo.id)}
                            className="shrink-0 rounded-lg p-1.5 opacity-70 hover:bg-red-500/15 hover:text-red-700"
                            title="To-Do direkt löschen"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                    {renderSubtasksSection(todo, isRecurringContext)}
                    {renderAssignPopover(todo)}
                  </motion.div>
                );
              };

              const isMobileEditingTitle =
                editingTitleOccKey === mobileOverlayOcc.occurrenceKey;
              const isMobileEditingTime =
                editingTimeOccKey === mobileOverlayOcc.occurrenceKey;
              const isMobileEditingCat =
                editingCatOccKey === mobileOverlayOcc.occurrenceKey;

              return (
                <>
                  <div className="mb-4 flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {isMobileEditingTitle ? (
                        <input
                          type="text"
                          autoFocus
                          value={editingTitleVal}
                          onChange={(e) => setEditingTitleVal(e.target.value)}
                          onBlur={async () => {
                            const clean = editingTitleVal.trim();
                            setEditingTitleOccKey(null);
                            if (clean && clean !== mobileOverlayOcc.title) {
                              await onUpdateEventDetails(mobileOverlayOcc, {title: clean});
                            }
                          }}
                          onKeyDown={async (e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const clean = editingTitleVal.trim();
                              setEditingTitleOccKey(null);
                              if (clean && clean !== mobileOverlayOcc.title) {
                                await onUpdateEventDetails(mobileOverlayOcc, {title: clean});
                              }
                            } else if (e.key === 'Escape') {
                              setEditingTitleOccKey(null);
                            }
                          }}
                          className="w-full rounded-lg border border-slate-300 px-2 py-1 text-sm font-semibold text-slate-900 outline-none focus:border-blue-500"
                        />
                      ) : (
                        <h3
                          onClick={() => {
                            setEditingTimeOccKey(null);
                            setEditingCatOccKey(null);
                            setEditingTitleVal(mobileOverlayOcc.title);
                            setEditingTitleOccKey(mobileOverlayOcc.occurrenceKey);
                          }}
                          className="cursor-text truncate text-base font-semibold text-slate-900"
                          title="Klicken: Titel bearbeiten"
                        >
                          {mobileOverlayOcc.title}
                        </h3>
                      )}

                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {isMobileEditingTime ? (
                          <div className="flex items-center gap-1">
                            <ClockTimePicker
                              compact
                              value={editingStartVal}
                              onChange={(nextStart) => {
                                setEditingStartVal(nextStart);
                                if (nextStart && editingEndVal && editingEndVal > nextStart) {
                                  onMoveOrResize(
                                    mobileOverlayOcc.event,
                                    mobileOverlayOcc.originalDate,
                                    dateAndTimeToIso(
                                      mobileOverlayOcc.displayDate,
                                      nextStart
                                    ),
                                    dateAndTimeToIso(
                                      mobileOverlayOcc.displayDate,
                                      editingEndVal
                                    )
                                  );
                                }
                              }}
                              ariaLabel="Startzeit"
                            />
                            <span>–</span>
                            <ClockTimePicker
                              compact
                              value={editingEndVal}
                              onChange={(nextEnd) => {
                                setEditingEndVal(nextEnd);
                                if (editingStartVal && nextEnd && nextEnd > editingStartVal) {
                                  onMoveOrResize(
                                    mobileOverlayOcc.event,
                                    mobileOverlayOcc.originalDate,
                                    dateAndTimeToIso(
                                      mobileOverlayOcc.displayDate,
                                      editingStartVal
                                    ),
                                    dateAndTimeToIso(
                                      mobileOverlayOcc.displayDate,
                                      nextEnd
                                    )
                                  );
                                }
                              }}
                              ariaLabel="Endzeit"
                            />
                            <button
                              type="button"
                              onClick={() => setEditingTimeOccKey(null)}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span
                            onClick={() => {
                              setEditingCatOccKey(null);
                              setEditingTitleOccKey(null);
                              setEditingStartVal(
                                minutesToTimeStr(mobileOverlayOcc.startMinutes)
                              );
                              setEditingEndVal(
                                minutesToTimeStr(mobileOverlayOcc.endMinutes) === '24:00'
                                  ? '23:59'
                                  : minutesToTimeStr(mobileOverlayOcc.endMinutes)
                              );
                              setEditingTimeOccKey(mobileOverlayOcc.occurrenceKey);
                            }}
                            className="font-mono-tabular cursor-pointer rounded px-1 py-0.5 hover:bg-slate-100"
                            title="Klicken: Uhrzeit ändern"
                          >
                            {minutesToTimeStr(mobileOverlayOcc.startMinutes)}–
                            {minutesToTimeStr(mobileOverlayOcc.endMinutes)}
                          </span>
                        )}

                        <span
                          onClick={() => {
                            setEditingTimeOccKey(null);
                            setEditingTitleOccKey(null);
                            setEditingCatOccKey(
                              isMobileEditingCat ? null : mobileOverlayOcc.occurrenceKey
                            );
                            setShowInlineColorWheel(false);
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100"
                          title="Klicken: Kategorie ändern"
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{backgroundColor: mobileOverlayOcc.colorHex}}
                          />
                          <span>{mobileOverlayOcc.categoryName || 'Kategorie'}</span>
                        </span>
                      </div>

                      {isMobileEditingCat && (
                        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                          <div className="mb-1.5 flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-600">
                              Kategorie &amp; Farbe
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowInlineColorWheel((v) => !v)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-200/70"
                              title="Farbenrad"
                            >
                              <Palette className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {categories.map((cat) => (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={async () => {
                                  await onUpdateEventDetails(mobileOverlayOcc, {
                                    category_id: cat.id,
                                    custom_color: null,
                                  });
                                  setEditingCatOccKey(null);
                                  setShowInlineColorWheel(false);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px]"
                              >
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{backgroundColor: cat.color}}
                                />
                                <span>{cat.name}</span>
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={async () => {
                                await onUpdateEventDetails(mobileOverlayOcc, {
                                  category_id: null,
                                  custom_color: null,
                                });
                                setEditingCatOccKey(null);
                                setShowInlineColorWheel(false);
                              }}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                            >
                              Keine
                            </button>
                          </div>
                          {showInlineColorWheel && (
                            <div className="mt-2.5 flex justify-center border-t border-slate-200 pt-2">
                              <ColorWheel
                                value={
                                  mobileOverlayOcc.event.custom_color ||
                                  mobileOverlayOcc.colorHex
                                }
                                onChange={(hex) =>
                                  void onUpdateEventDetails(mobileOverlayOcc, {
                                    category_id: null,
                                    custom_color: hex,
                                  })
                                }
                                size={120}
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenEventAttachments(mobileOverlayOcc)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                        title="Anhänge & Links"
                      >
                        <Paperclip className="h-4 w-4" />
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

                  {/* Quick-Add Event Todo inside Mobile Overlay */}
                  <form
                    className="mb-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const clean = mobileQuickTitle.trim();
                      if (!clean || mobileQuickSavingRef.current) return;
                      mobileQuickSavingRef.current = true;
                      setMobileQuickTitle('');
                      try {
                        await onCreateEventTodo(
                          mobileOverlayOcc.event.id,
                          mobileQuickSubId || null,
                          clean
                        );
                      } finally {
                        mobileQuickSavingRef.current = false;
                      }
                    }}
                  >
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={mobileQuickTitle}
                        onChange={(e) => setMobileQuickTitle(e.target.value)}
                        onBlur={async (e) => {
                          const form = e.currentTarget.closest('form');
                          if (form && e.relatedTarget && form.contains(e.relatedTarget as Node)) {
                            return;
                          }
                          const clean = mobileQuickTitle.trim();
                          if (!clean || mobileQuickSavingRef.current) return;
                          mobileQuickSavingRef.current = true;
                          setMobileQuickTitle('');
                          try {
                            await onCreateEventTodo(
                              mobileOverlayOcc.event.id,
                              mobileQuickSubId || null,
                              clean
                            );
                          } finally {
                            mobileQuickSavingRef.current = false;
                          }
                        }}
                        placeholder="Neues To-Do hinzufügen..."
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                      />
                    </div>
                    {mobileOverlayOcc.subEvents.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setMobileQuickSubId('')}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            mobileQuickSubId === ''
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          Haupttermin
                        </button>
                        {mobileOverlayOcc.subEvents.map((se) => (
                          <button
                            key={se.id}
                            type="button"
                            onClick={() => setMobileQuickSubId(se.id)}
                            className={`max-w-full truncate rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                              mobileQuickSubId === se.id
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {se.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </form>

                  <div className="max-h-[50vh] space-y-2 overflow-y-auto">
                    {openMobileTodos.map((todo, tIdx) =>
                      renderMobileTodo(todo, tIdx, false)
                    )}

                    {doneMobileTodos.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70">
                        <button
                          type="button"
                          onClick={() => toggleDoneGroup(mobileOverlayOcc.occurrenceKey)}
                          className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-slate-600"
                        >
                          {isMobileDoneExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          <span>Erledigte To-Dos ({doneMobileTodos.length})</span>
                        </button>
                        {isMobileDoneExpanded && (
                          <div className="space-y-2 border-t border-slate-200/70 p-2">
                            {doneMobileTodos.map((todo, tIdx) =>
                              renderMobileTodo(todo, tIdx, true)
                            )}
                          </div>
                        )}
                      </div>
                    )}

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
