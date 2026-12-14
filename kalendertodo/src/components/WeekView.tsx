import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowRightLeft,
  Cake,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  GripHorizontal,
  GripVertical,
  Link2,
  ListPlus,
  ListTodo,
  Palette,
  Paperclip,
  Plus,
  Repeat,
  RotateCw,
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
  ViewMode,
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
import {
  compareTodosByPriority,
  computeTabPacking,
  getLooseTodosForDate,
  getPriorityMeta,
  isTodoCompletedOnDate,
  nextTodoPriority,
} from '../utils/recurrence';
import {ClockTimePicker} from './ClockTimePicker';
import {ColorWheel} from './ColorWheel';
import {TodoMovePopover} from './TodoMovePopover';
import {WeekDatePicker} from './WeekDatePicker';

interface WeekViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  occurrences: EventOccurrence[];
  categories: Category[];
  allTodos: TodoItem[];
  completions: TodoCompletion[];
  onOpenDay: (dateStr: string, focusOccurrenceKey?: string) => void;
  onSwitchView?: (view: ViewMode) => void;
  onCreateNewEvent?: () => void;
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
  onUpdateTodoFields?: (
    todoId: string,
    patch: {
      title?: string;
      is_starred?: boolean;
      is_birthday?: boolean;
      priority?: TodoPriority;
    }
  ) => Promise<void>;
  onDeleteTodo?: (todoId: string) => Promise<void>;
  onOpenLooseTodoRecurrence?: (todo: TodoItem) => void;
  onOpenAttachment: (att: AttachmentItem) => void;
  getOccurrencesForDate?: (dateStr: string) => EventOccurrence[];
  darkMode?: boolean;
}

interface PopoutTabState {
  occurrenceKey: string;
  focusedItemId?: string;
}

interface QuickAddState {
  occurrenceKey: string;
  subEventId: string;
  title: string;
}

interface SubQuickAddState {
  occurrenceKey: string;
  title: string;
  startTime: string;
  endTime: string;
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
    }
  | {
      mode: 'zoom';
      startLogicalY: number;
      startHourHeight: number;
      anchorHour: number;
      pointerOffsetInScroller: number;
    };

const WEEK_HOUR_HEIGHT_KEY = 'kalendertodo-week-hour-height';
const WEEK_DAYS_COUNT_KEY = 'kalendertodo-week-days';

export const WeekView: React.FC<WeekViewProps> = ({
  selectedDate,
  onSelectDate,
  occurrences,
  categories,
  allTodos,
  completions,
  onOpenDay,
  onSwitchView,
  onCreateNewEvent,
  onCreateEventAt,
  onUpdateEventDetails,
  onOpenEventAttachments,
  onOpenEventRecurrence,
  onRequestDeleteEvent,
  onCreateSubEvent,
  onMoveOrResize,
  onToggleTodo,
  onQuickAddLooseTodo,
  onCreateEventTodo,
  onReassignTodo,
  onUpdateTodoFields,
  onDeleteTodo,
  onOpenLooseTodoRecurrence,
  onOpenAttachment,
  getOccurrencesForDate,
  darkMode = false,
}) => {
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const [weekDaysCount, setWeekDaysCount] = useState<5 | 7>(() => {
    try {
      const saved = localStorage.getItem(WEEK_DAYS_COUNT_KEY);
      return saved === '5' ? 5 : 7;
    } catch {
      return 7;
    }
  });

  const [hourHeight, setHourHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(WEEK_HOUR_HEIGHT_KEY));
      if (Number.isFinite(saved) && saved >= 28 && saved <= 140) return saved;
    } catch {
      // ignore
    }
    return HOUR_HEIGHT_WEEK;
  });

  // Track viewport size for mobile auto-landscape fallback
  const [viewport, setViewport] = useState<{width: number; height: number}>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));
  const [manualPortraitOverride, setManualPortraitOverride] = useState(false);

  useEffect(() => {
    const onResize = () => {
      setViewport({width: window.innerWidth, height: window.innerHeight});
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);

    // Attempt native orientation lock to landscape for installed PWA / supported browsers
    const orientation = (screen as Screen & {
      orientation?: {lock?: (mode: string) => Promise<void>; unlock?: () => void};
    }).orientation;
    const isMobileSize = window.innerWidth < 900 || window.innerHeight < 900;
    if (isMobileSize && orientation?.lock) {
      orientation.lock('landscape').catch(() => {
        // Fallback CSS rotation handles portrait viewports automatically
      });
    }

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      try {
        orientation?.unlock?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const isNarrowPortrait = viewport.width < 640 && viewport.height > viewport.width;
  const isCssRotated = isNarrowPortrait && !manualPortraitOverride;
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isMobile =
    isNarrowPortrait ||
    Math.min(viewport.width, viewport.height) < 640 ||
    viewport.width < 768 ||
    (isCoarsePointer && Math.min(viewport.width, viewport.height) < 768);

  useEffect(() => {
    try {
      localStorage.setItem(WEEK_DAYS_COUNT_KEY, String(weekDaysCount));
    } catch {
      // ignore
    }
  }, [weekDaysCount]);

  useEffect(() => {
    try {
      localStorage.setItem(WEEK_HOUR_HEIGHT_KEY, String(hourHeight));
    } catch {
      // ignore
    }
  }, [hourHeight]);

  const displayedDates = useMemo(
    () => (weekDaysCount === 5 ? weekDates.slice(0, 5) : weekDates),
    [weekDates, weekDaysCount]
  );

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
  const weekRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const gridBodyRef = useRef<HTMLDivElement | null>(null);

  const [popout, setPopout] = useState<PopoutTabState | null>(null);
  const [popoutShowDone, setPopoutShowDone] = useState(false);
  const [quickAdd, setQuickAdd] = useState<QuickAddState | null>(null);
  const [subQuickAdd, setSubQuickAdd] = useState<SubQuickAddState | null>(null);
  const [assignPickerTodoId, setAssignPickerTodoId] = useState<string | null>(null);
  const [openLooseDay, setOpenLooseDay] = useState<string | null>(null);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [looseInput, setLooseInput] = useState('');
  const [drag, setDrag] = useState<DragInteraction | null>(null);
  const [pointerActive, setPointerActive] = useState(false);

  // Inline event detail editing (dissolved EventModal)
  const [editingTitleOccKey, setEditingTitleOccKey] = useState<string | null>(null);
  const [editingTitleVal, setEditingTitleVal] = useState('');
  const [editingTimeOccKey, setEditingTimeOccKey] = useState<string | null>(null);
  const [editingStartVal, setEditingStartVal] = useState('');
  const [editingEndVal, setEditingEndVal] = useState('');
  const [editingCatOccKey, setEditingCatOccKey] = useState<string | null>(null);
  const [showInlineColorWheel, setShowInlineColorWheel] = useState(false);
  const [settingsMenuOccKey, setSettingsMenuOccKey] = useState<string | null>(null);

  // Popout inline editing (Title / Time / Category & Color inside To-Do window)
  const [popoutEditField, setPopoutEditField] = useState<'title' | 'time' | 'cat' | null>(
    null
  );
  const [popoutTitleVal, setPopoutTitleVal] = useState('');
  const [popoutStartVal, setPopoutStartVal] = useState('');
  const [popoutEndVal, setPopoutEndVal] = useState('');
  const [popoutColorWheel, setPopoutColorWheel] = useState(false);

  useEffect(() => {
    setPopoutEditField(null);
    setPopoutColorWheel(false);
  }, [popout?.occurrenceKey]);

  // Double-click / long-press To-Do rename state (loose & popout)
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [editingTodoTitle, setEditingTodoTitle] = useState('');
  const todoTitleLongPressRef = useRef<{
    todoId: string;
    startX: number;
    startY: number;
    timerId: number;
  } | null>(null);

  const clearTodoTitleLongPress = useCallback(() => {
    const active = todoTitleLongPressRef.current;
    if (active) {
      window.clearTimeout(active.timerId);
      todoTitleLongPressRef.current = null;
    }
  }, []);

  const startTodoTitleLongPress = useCallback(
    (e: React.PointerEvent, todo: TodoItem) => {
      if (!onUpdateTodoFields || e.button > 0) return;
      clearTodoTitleLongPress();
      const startX = e.clientX;
      const startY = e.clientY;
      const timerId = window.setTimeout(() => {
        todoTitleLongPressRef.current = null;
        setEditingTodoId(todo.id);
        setEditingTodoTitle(todo.title);
      }, 450);
      todoTitleLongPressRef.current = {
        todoId: todo.id,
        startX,
        startY,
        timerId,
      };
    },
    [clearTodoTitleLongPress, onUpdateTodoFields]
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

  // WeekView To-Do drag-and-drop state
  const [draggingTodoId, setDraggingTodoId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<
    | {type: 'event'; occurrenceKey: string; eventId: string; displayDate: string}
    | {
        type: 'sub';
        occurrenceKey: string;
        eventId: string;
        subEventId: string;
        displayDate: string;
      }
    | {type: 'loose'; dateStr: string}
    | null
  >(null);

  // Draggable popovers (position resets automatically each time a popover opens)
  const loosePopoverDrag = useDraggableFloating(openLooseDay, {rotated: isCssRotated});
  const popoutDrag = useDraggableFloating(popout?.occurrenceKey ?? null, {
    rotated: isCssRotated,
  });
  const quickAddDrag = useDraggableFloating(quickAdd?.occurrenceKey ?? null, {
    rotated: isCssRotated,
  });
  const subQuickAddDrag = useDraggableFloating(subQuickAdd?.occurrenceKey ?? null, {
    rotated: isCssRotated,
  });

  const [recentlyMovedTodoId, setRecentlyMovedTodoId] = useState<string | null>(null);
  const recentMoveTimerRef = useRef<number | null>(null);
  const markRecentlyMoved = useCallback((todoId: string) => {
    setRecentlyMovedTodoId(todoId);
    if (recentMoveTimerRef.current) {
      window.clearTimeout(recentMoveTimerRef.current);
    }
    recentMoveTimerRef.current = window.setTimeout(() => {
      setRecentlyMovedTodoId((prev) => (prev === todoId ? null : prev));
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (recentMoveTimerRef.current) window.clearTimeout(recentMoveTimerRef.current);
      clearTodoTitleLongPress();
    };
  }, [clearTodoTitleLongPress]);

  const pendingCreateRef = useRef<{
    dayIndex: number;
    dateStr: string;
    startClientX: number;
    startClientY: number;
    startMinutes: number;
    pointerType: string;
    timerId: number;
    activated: boolean;
  } | null>(null);
  const createActiveRef = useRef(false);
  const moveActiveRef = useRef(false);
  const resizeActiveRef = useRef(false);
  const dragRef = useRef<DragInteraction | null>(null);
  dragRef.current = drag;

  const pendingTouchMoveRef = useRef<{
    occ: EventOccurrence;
    dayIndex: number;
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

  const suppressNextClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);
  const singleClickTimerRef = useRef<number | null>(null);
  const dismissTapRef = useRef<{x: number; y: number; timerId: number} | null>(null);
  const clearSingleClickTimer = useCallback(() => {
    if (singleClickTimerRef.current) {
      window.clearTimeout(singleClickTimerRef.current);
      singleClickTimerRef.current = null;
    }
  }, []);
  const toggleEventPopout = useCallback((occKey: string) => {
    setQuickAdd(null);
    setSubQuickAdd(null);
    setOpenLooseDay(null);
    setAssignPickerTodoId(null);
    setEditingTitleOccKey(null);
    setEditingTimeOccKey(null);
    setEditingCatOccKey(null);
    setSettingsMenuOccKey(null);
    setPopout((prev) => {
      if (prev?.occurrenceKey === occKey) {
        setPopoutShowDone(false);
        return null;
      }
      setPopoutShowDone(false);
      return {occurrenceKey: occKey};
    });
  }, []);
  const scheduleSingleClickPopout = useCallback(
    (occKey: string) => {
      clearSingleClickTimer();
      singleClickTimerRef.current = window.setTimeout(() => {
        singleClickTimerRef.current = null;
        toggleEventPopout(occKey);
      }, 220);
    },
    [clearSingleClickTimer, toggleEventPopout]
  );
  const triggerSuppressNextClick = useCallback(() => {
    suppressNextClickRef.current = true;
    if (suppressClickTimerRef.current) {
      window.clearTimeout(suppressClickTimerRef.current);
    }
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = false;
      suppressClickTimerRef.current = null;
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
      if (suppressClickTimerRef.current) {
        window.clearTimeout(suppressClickTimerRef.current);
      }
      if (singleClickTimerRef.current) {
        window.clearTimeout(singleClickTimerRef.current);
      }
      if (dismissTapRef.current) {
        window.clearTimeout(dismissTapRef.current.timerId);
        dismissTapRef.current = null;
      }
    };
  }, []);

  const initialScrollDoneRef = useRef(false);

  useEffect(() => {
    if (initialScrollDoneRef.current) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = 6 * hourHeight - 16;
      initialScrollDoneRef.current = true;
    }
  }, [hourHeight]);

  const quickAddRef = useRef(quickAdd);
  quickAddRef.current = quickAdd;
  const subQuickAddRef = useRef(subQuickAdd);
  subQuickAddRef.current = subQuickAdd;
  const openLooseDayRef = useRef(openLooseDay);
  openLooseDayRef.current = openLooseDay;
  const looseInputRef = useRef(looseInput);
  looseInputRef.current = looseInput;
  const looseSavingRef = useRef(false);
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

  const flushWeekDrafts = useCallback(() => {
    const qa = quickAddRef.current;
    if (qa) {
      quickAddRef.current = null;
      setQuickAdd(null);
      const occ = occurrences.find((o) => o.occurrenceKey === qa.occurrenceKey);
      if (occ && qa.title.trim()) {
        void onCreateEventTodo(occ.event.id, qa.subEventId || null, qa.title.trim());
      }
    }

    const sqa = subQuickAddRef.current;
    if (sqa) {
      subQuickAddRef.current = null;
      setSubQuickAdd(null);
      const occ = occurrences.find((o) => o.occurrenceKey === sqa.occurrenceKey);
      const hasAny = Boolean(
        sqa.title.trim() || sqa.startTime.trim() || sqa.endTime.trim()
      );
      if (occ && hasAny) {
        void onCreateSubEvent(
          occ.event.id,
          sqa.title.trim() || 'Untertermin',
          sqa.startTime || undefined,
          sqa.endTime || undefined
        );
      }
    }

    const looseDay = openLooseDayRef.current;
    const looseText = looseInputRef.current.trim();
    if (looseDay && looseText && !looseSavingRef.current) {
      looseSavingRef.current = true;
      looseInputRef.current = '';
      setLooseInput('');
      void Promise.resolve(onQuickAddLooseTodo(looseText, looseDay)).finally(() => {
        looseSavingRef.current = false;
      });
    }

    const timeDraft = editingTimeRef.current;
    if (timeDraft.occKey) {
      const occ = occurrences.find((o) => o.occurrenceKey === timeDraft.occKey);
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
  }, [occurrences, onCreateEventTodo, onCreateSubEvent, onQuickAddLooseTodo, onMoveOrResize]);

  // Close all popovers on click outside or Escape (auto-saving non-empty drafts)
  useEffect(() => {
    const hasOpenPopover = Boolean(
      popout ||
        quickAdd ||
        subQuickAdd ||
        openLooseDay ||
        datePickerOpen ||
        assignPickerTodoId ||
        editingTitleOccKey ||
        editingTimeOccKey ||
        editingCatOccKey ||
        settingsMenuOccKey
    );
    if (!hasOpenPopover) return;

    const activePopoverOwner = datePickerOpen
      ? 'datepicker'
      : openLooseDay
        ? `loose:${openLooseDay}`
        : popout
          ? `occ:${popout.occurrenceKey}`
          : quickAdd
            ? `occ:${quickAdd.occurrenceKey}`
            : subQuickAdd
              ? `occ:${subQuickAdd.occurrenceKey}`
              : settingsMenuOccKey
                ? `occ:${settingsMenuOccKey}`
                : editingTimeOccKey
                  ? `occ:${editingTimeOccKey}`
                  : editingCatOccKey
                    ? `occ:${editingCatOccKey}`
                    : editingTitleOccKey
                      ? `occ:${editingTitleOccKey}`
                      : null;

    const handleDocPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('[data-week-popover="true"]') ||
        target.closest('[data-clock-popover="true"]')
      ) {
        return;
      }
      const triggerEl = target.closest('[data-week-popover-trigger="true"]') as HTMLElement | null;
      if (
        triggerEl &&
        activePopoverOwner &&
        triggerEl.dataset.popoverOwner === activePopoverOwner
      ) {
        return;
      }

      if (dismissTapRef.current) {
        window.clearTimeout(dismissTapRef.current.timerId);
      }
      const timerId = window.setTimeout(() => {
        dismissTapRef.current = null;
      }, 500);
      dismissTapRef.current = {x: e.clientX, y: e.clientY, timerId};
      triggerSuppressNextClick();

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

      flushWeekDrafts();
      setPopout(null);
      setPopoutShowDone(false);
      setQuickAdd(null);
      setSubQuickAdd(null);
      setOpenLooseDay(null);
      setDatePickerOpen(false);
      setAssignPickerTodoId(null);
      setEditingTitleOccKey(null);
      setEditingCatOccKey(null);
      setSettingsMenuOccKey(null);
      setShowInlineColorWheel(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        quickAddRef.current = null;
        subQuickAddRef.current = null;
        setPopout(null);
        setPopoutShowDone(false);
        setQuickAdd(null);
        setSubQuickAdd(null);
        setOpenLooseDay(null);
        setDatePickerOpen(false);
        setAssignPickerTodoId(null);
        setEditingTitleOccKey(null);
        setEditingTimeOccKey(null);
        setEditingCatOccKey(null);
        setSettingsMenuOccKey(null);
        setEditingTodoId(null);
        setShowInlineColorWheel(false);
      }
    };

    document.addEventListener('pointerdown', handleDocPointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleDocPointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    popout,
    quickAdd,
    subQuickAdd,
    openLooseDay,
    datePickerOpen,
    assignPickerTodoId,
    editingTitleOccKey,
    editingTimeOccKey,
    editingCatOccKey,
    settingsMenuOccKey,
    flushWeekDrafts,
    triggerSuppressNextClick,
  ]);

  const occurrencesByDate = useMemo(() => {
    const map = new Map<string, EventOccurrence[]>();
    for (const d of weekDates) map.set(d, []);
    for (const occ of occurrences) {
      const list = map.get(occ.displayDate);
      if (list) list.push(occ);
    }
    return map;
  }, [occurrences, weekDates]);

  const getLogicalCoords = (clientX: number, clientY: number) => {
    const grid = gridBodyRef.current;
    if (!grid) return {relX: 0, relY: 0, logicalWidth: 1};
    const rect = grid.getBoundingClientRect();
    if (isCssRotated) {
      return {
        relX: clientY - rect.top,
        relY: rect.right - clientX,
        logicalWidth: rect.height,
      };
    }
    return {
      relX: clientX - rect.left,
      relY: clientY - rect.top,
      logicalWidth: rect.width,
    };
  };

  const getLogicalPointerY = (clientX: number, clientY: number) =>
    isCssRotated ? -clientX : clientY;

  const yToMinutes = (clientX: number, clientY: number): number => {
    const {relY} = getLogicalCoords(clientX, clientY);
    const mins = (relY / hourHeight) * 60;
    return clampMinutes(snapMinutes(mins), 0, MINUTES_IN_DAY);
  };

  const xToDayIndex = (clientX: number, clientY: number): number => {
    const {relX, logicalWidth} = getLogicalCoords(clientX, clientY);
    const timeColWidth = 52;
    const colsWidth = Math.max(1, logicalWidth - timeColWidth);
    const offsetX = relX - timeColWidth;
    const colCount = displayedDates.length;
    return Math.min(colCount - 1, Math.max(0, Math.floor((offsetX / colsWidth) * colCount)));
  };

  useEffect(() => {
    if (!drag && !pointerActive) return;

    const finishCreate = (createState: Extract<DragInteraction, {mode: 'create'}>) => {
      const startM = Math.min(createState.startMinutes, createState.currentMinutes);
      const rawEndM = Math.max(createState.startMinutes, createState.currentMinutes);
      const endM = Math.max(startM + 15, rawEndM === startM ? startM + 15 : rawEndM);
      const dateStr = displayedDates[createState.dayIndex];
      createActiveRef.current = false;
      dragRef.current = null;
      setPointerActive(false);
      setDrag(null);
      if (dateStr) {
        onCreateEventAt(
          dateStr,
          minutesToTimeStr(startM),
          minutesToTimeStr(clampMinutes(endM, 15, MINUTES_IN_DAY))
        );
      }
    };

    const finishMove = (moveState: Extract<DragInteraction, {mode: 'move'}>) => {
      if (moveState.hasMoved) {
        clearSingleClickTimer();
        triggerSuppressNextClick();
        const targetDate = displayedDates[moveState.currentDayIndex];
        if (targetDate) {
          const changedDate = targetDate !== moveState.occ.displayDate;
          const changedTime = moveState.currentStartMinutes !== moveState.occ.startMinutes;
          if (changedDate || changedTime) {
            const newStartIso = dateAndTimeToIso(
              targetDate,
              minutesToTimeStr(moveState.currentStartMinutes)
            );
            const newEndIso = dateAndTimeToIso(
              targetDate,
              minutesToTimeStr(moveState.currentStartMinutes + moveState.durationMinutes)
            );
            onMoveOrResize(
              moveState.occ.event,
              moveState.occ.originalDate,
              newStartIso,
              newEndIso
            );
          }
        }
      }
      if (pendingTouchMoveRef.current) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
      }
      moveActiveRef.current = false;
      dragRef.current = null;
      setPointerActive(false);
      setDrag(null);
    };

    const finishResize = (resizeState: Extract<DragInteraction, {mode: 'resize'}>) => {
      if (
        resizeState.hasResized &&
        resizeState.currentEndMinutes !== resizeState.occ.endMinutes
      ) {
        triggerSuppressNextClick();
        const newStartIso = dateAndTimeToIso(
          resizeState.occ.displayDate,
          minutesToTimeStr(resizeState.occ.startMinutes)
        );
        const newEndIso = dateAndTimeToIso(
          resizeState.occ.displayDate,
          minutesToTimeStr(resizeState.currentEndMinutes)
        );
        onMoveOrResize(
          resizeState.occ.event,
          resizeState.occ.originalDate,
          newStartIso,
          newEndIso
        );
      }
      resizeActiveRef.current = false;
      dragRef.current = null;
      setPointerActive(false);
      setDrag(null);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        const dx = Math.abs(e.clientX - pendingTouchResizeRef.current.startClientX);
        const dy = Math.abs(e.clientY - pendingTouchResizeRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingTouchResizeRef.current.timerId);
          pendingTouchResizeRef.current = null;
          resizeActiveRef.current = false;
          setPointerActive(false);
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
          setPointerActive(false);
        }
        return;
      }

      if (pendingCreateRef.current && !pendingCreateRef.current.activated) {
        const dx = Math.abs(e.clientX - pendingCreateRef.current.startClientX);
        const dy = Math.abs(e.clientY - pendingCreateRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingCreateRef.current.timerId);
          if (pendingCreateRef.current.pointerType === 'touch') {
            // On touch BEFORE hold activates: movement means scrolling — never create!
            pendingCreateRef.current = null;
            createActiveRef.current = false;
            setPointerActive(false);
            return;
          }
          // Desktop mouse drag immediately creates
          pendingCreateRef.current.activated = true;
          createActiveRef.current = true;
          const p = pendingCreateRef.current;
          const nextDrag: DragInteraction = {
            mode: 'create',
            dayIndex: p.dayIndex,
            startMinutes: p.startMinutes,
            currentMinutes: yToMinutes(e.clientX, e.clientY),
          };
          dragRef.current = nextDrag;
          setDrag(nextDrag);
        }
        return;
      }

      const activeDrag = dragRef.current || drag;
      if (!activeDrag) return;

      if (activeDrag.mode === 'zoom') {
        const dy = getLogicalPointerY(e.clientX, e.clientY) - activeDrag.startLogicalY;
        const nextHeight = Math.max(
          28,
          Math.min(140, Math.round(activeDrag.startHourHeight + dy * 0.45))
        );
        setHourHeight(nextHeight);
        const scroller = scrollContainerRef.current;
        if (scroller) {
          scroller.scrollTop = Math.max(
            0,
            activeDrag.anchorHour * nextHeight - activeDrag.pointerOffsetInScroller
          );
        }
        return;
      }

      if (activeDrag.mode === 'create') {
        const cur = yToMinutes(e.clientX, e.clientY);
        setDrag((prev) => {
          if (!prev || prev.mode !== 'create') return prev;
          const next = {...prev, currentMinutes: cur};
          dragRef.current = next;
          return next;
        });
      } else if (activeDrag.mode === 'move') {
        const dx = Math.abs(e.clientX - activeDrag.startClientX);
        const dy = Math.abs(e.clientY - activeDrag.startClientY);
        const moved = activeDrag.hasMoved || dx > 8 || dy > 8;
        const nextDay = xToDayIndex(e.clientX, e.clientY);
        const pointerMins = yToMinutes(e.clientX, e.clientY);
        const nextStart = clampMinutes(
          snapMinutes(pointerMins - activeDrag.offsetMinutes),
          0,
          MINUTES_IN_DAY - activeDrag.durationMinutes
        );
        setDrag((prev) => {
          if (!prev || prev.mode !== 'move') return prev;
          const next: DragInteraction = {
            ...prev,
            hasMoved: moved,
            currentDayIndex: nextDay,
            currentStartMinutes: nextStart,
          };
          dragRef.current = next;
          return next;
        });
      } else if (activeDrag.mode === 'resize') {
        const pointerMins = yToMinutes(e.clientX, e.clientY);
        const nextEnd = clampMinutes(
          Math.max(activeDrag.occ.startMinutes + 15, pointerMins),
          activeDrag.occ.startMinutes + 15,
          MINUTES_IN_DAY
        );
        setDrag((prev) => {
          if (!prev || prev.mode !== 'resize') return prev;
          const next: DragInteraction = {
            ...prev,
            currentEndMinutes: nextEnd,
            hasResized: true,
          };
          dragRef.current = next;
          return next;
        });
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        const dx = Math.abs(touch.clientX - pendingTouchResizeRef.current.startClientX);
        const dy = Math.abs(touch.clientY - pendingTouchResizeRef.current.startClientY);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(pendingTouchResizeRef.current.timerId);
          pendingTouchResizeRef.current = null;
          resizeActiveRef.current = false;
          setPointerActive(false);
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
          setPointerActive(false);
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
          setPointerActive(false);
        }
        return;
      }
      if (createActiveRef.current || dragRef.current?.mode === 'create') {
        if (e.cancelable) e.preventDefault();
        const cur = yToMinutes(touch.clientX, touch.clientY);
        setDrag((prev) => {
          if (!prev || prev.mode !== 'create') return prev;
          const next = {...prev, currentMinutes: cur};
          dragRef.current = next;
          return next;
        });
      } else if (moveActiveRef.current || dragRef.current?.mode === 'move') {
        if (e.cancelable) e.preventDefault();
        const currentMove = dragRef.current;
        if (!currentMove || currentMove.mode !== 'move') return;
        const nextDay = xToDayIndex(touch.clientX, touch.clientY);
        const pointerMins = yToMinutes(touch.clientX, touch.clientY);
        const nextStart = clampMinutes(
          snapMinutes(pointerMins - currentMove.offsetMinutes),
          0,
          MINUTES_IN_DAY - currentMove.durationMinutes
        );
        setDrag((prev) => {
          if (!prev || prev.mode !== 'move') return prev;
          const next: DragInteraction = {
            ...prev,
            hasMoved: true,
            currentDayIndex: nextDay,
            currentStartMinutes: nextStart,
          };
          dragRef.current = next;
          return next;
        });
      } else if (resizeActiveRef.current || dragRef.current?.mode === 'resize') {
        if (e.cancelable) e.preventDefault();
        const currentResize = dragRef.current;
        if (!currentResize || currentResize.mode !== 'resize') return;
        const pointerMins = yToMinutes(touch.clientX, touch.clientY);
        const nextEnd = clampMinutes(
          Math.max(currentResize.occ.startMinutes + 15, pointerMins),
          currentResize.occ.startMinutes + 15,
          MINUTES_IN_DAY
        );
        setDrag((prev) => {
          if (!prev || prev.mode !== 'resize') return prev;
          const next: DragInteraction = {
            ...prev,
            currentEndMinutes: nextEnd,
            hasResized: true,
          };
          dragRef.current = next;
          return next;
        });
      }
    };

    const handlePointerCancel = (e?: Event) => {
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
      dragRef.current = null;
      setPointerActive(false);
      setDrag(null);
    };

    const handlePointerUp = () => {
      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        window.clearTimeout(pendingTouchResizeRef.current.timerId);
        pendingTouchResizeRef.current = null;
        resizeActiveRef.current = false;
        setPointerActive(false);
        return;
      }

      if (pendingTouchMoveRef.current && !pendingTouchMoveRef.current.activated) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
        moveActiveRef.current = false;
        setPointerActive(false);
        return;
      }

      if (pendingCreateRef.current) {
        const {activated, timerId} = pendingCreateRef.current;
        window.clearTimeout(timerId);
        pendingCreateRef.current = null;
        setPointerActive(false);
        if (!activated) {
          createActiveRef.current = false;
          return;
        }
      }

      const activeDrag = dragRef.current || drag;
      if (!activeDrag) {
        createActiveRef.current = false;
        moveActiveRef.current = false;
        resizeActiveRef.current = false;
        setPointerActive(false);
        return;
      }

      if (activeDrag.mode === 'zoom') {
        dragRef.current = null;
        setPointerActive(false);
        setDrag(null);
        return;
      }

      if (activeDrag.mode === 'create') {
        finishCreate(activeDrag);
        return;
      }
      if (activeDrag.mode === 'move') {
        finishMove(activeDrag);
        return;
      }
      if (activeDrag.mode === 'resize') {
        finishResize(activeDrag);
        return;
      }
      dragRef.current = null;
      setPointerActive(false);
      setDrag(null);
    };

    const handleTouchEnd = () => {
      if (pendingCreateRef.current && !pendingCreateRef.current.activated) {
        window.clearTimeout(pendingCreateRef.current.timerId);
        pendingCreateRef.current = null;
        setPointerActive(false);
        return;
      }
      if (pendingTouchResizeRef.current && !pendingTouchResizeRef.current.activated) {
        window.clearTimeout(pendingTouchResizeRef.current.timerId);
        pendingTouchResizeRef.current = null;
        setPointerActive(false);
        return;
      }
      if (pendingTouchMoveRef.current && !pendingTouchMoveRef.current.activated) {
        window.clearTimeout(pendingTouchMoveRef.current.timerId);
        pendingTouchMoveRef.current = null;
        setPointerActive(false);
        return;
      }
      if (createActiveRef.current && dragRef.current?.mode === 'create') {
        finishCreate(dragRef.current);
      } else if (moveActiveRef.current && dragRef.current?.mode === 'move') {
        finishMove(dragRef.current);
      } else if (resizeActiveRef.current && dragRef.current?.mode === 'resize') {
        finishResize(dragRef.current);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('touchmove', handleTouchMove, {passive: false});
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handlePointerCancel);
    };
  });

  // In CSS-rotated mobile mode (fake landscape), map physical short-side (clientX) touch swipes to vertical scrollTop
  useEffect(() => {
    if (!isCssRotated) return;
    const root = weekRootRef.current;
    if (!root) return;

    let momentumRaf: number | null = null;
    let activePan: {
      targetEl: HTMLElement;
      startX: number;
      startY: number;
      lastX: number;
      lastTime: number;
      velocityX: number;
      scrolling: boolean;
    } | null = null;

    const stopMomentum = () => {
      if (momentumRaf !== null) {
        cancelAnimationFrame(momentumRaf);
        momentumRaf = null;
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      stopMomentum();
      if (e.touches.length !== 1) {
        activePan = null;
        return;
      }
      if (
        createActiveRef.current ||
        moveActiveRef.current ||
        resizeActiveRef.current ||
        dragRef.current
      ) {
        activePan = null;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-week-ruler="true"]')) {
        activePan = null;
        return;
      }
      const scrollEl = target.closest('[data-rotated-scroll="true"]') as HTMLElement | null;
      if (!scrollEl) {
        activePan = null;
        return;
      }
      const t = e.touches[0];
      activePan = {
        targetEl: scrollEl,
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        scrolling: false,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!activePan || e.touches.length !== 1) return;
      if (
        createActiveRef.current ||
        moveActiveRef.current ||
        resizeActiveRef.current ||
        dragRef.current
      ) {
        activePan = null;
        return;
      }
      const t = e.touches[0];
      const totalDx = Math.abs(t.clientX - activePan.startX);
      if (!activePan.scrolling) {
        if (totalDx <= 6) return;
        activePan.scrolling = true;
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
        setPointerActive(false);
        activePan.lastX = t.clientX;
        activePan.lastTime = performance.now();
        return;
      }

      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      const dx = t.clientX - activePan.lastX;
      const dt = Math.max(1, now - activePan.lastTime);
      activePan.targetEl.scrollTop += dx;
      const instVel = dx / dt;
      activePan.velocityX = activePan.velocityX * 0.45 + instVel * 0.55;
      activePan.lastX = t.clientX;
      activePan.lastTime = now;
    };

    const onTouchEnd = () => {
      if (!activePan) return;
      const ended = activePan;
      activePan = null;
      if (!ended.scrolling) return;

      triggerSuppressNextClick();
      let vel = ended.velocityX;
      if (Math.abs(vel) < 0.12) return;

      const el = ended.targetEl;
      let prevTime = performance.now();
      const step = () => {
        const now = performance.now();
        const dt = Math.min(32, Math.max(1, now - prevTime));
        prevTime = now;
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const nextTop = el.scrollTop + vel * dt;
        el.scrollTop = Math.max(0, Math.min(maxScroll, nextTop));
        vel *= Math.pow(0.94, dt / 16);
        if (Math.abs(vel) < 0.025 || nextTop <= 0 || nextTop >= maxScroll) {
          momentumRaf = null;
          return;
        }
        momentumRaf = requestAnimationFrame(step);
      };
      momentumRaf = requestAnimationFrame(step);
    };

    root.addEventListener('touchstart', onTouchStart, {passive: true});
    root.addEventListener('touchmove', onTouchMove, {passive: false});
    root.addEventListener('touchend', onTouchEnd, {passive: true});
    root.addEventListener('touchcancel', onTouchEnd, {passive: true});
    return () => {
      stopMomentum();
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('touchend', onTouchEnd);
      root.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isCssRotated, triggerSuppressNextClick]);

  const hours = Array.from({length: 24}, (_, i) => i);
  const gridColsStyle = {
    gridTemplateColumns: `52px repeat(${displayedDates.length}, minmax(0, 1fr))`,
  };

  return (
    <div
      ref={weekRootRef}
      className="flex h-full flex-col bg-white"
      style={
        isCssRotated
          ? {
              position: 'fixed',
              top: 0,
              left: '100vw',
              width: '100dvh',
              height: '100vw',
              transformOrigin: 'top left',
              transform: 'rotate(90deg)',
              zIndex: 40,
            }
          : undefined
      }
    >
      {/* Sub-toolbar (compact in rotated mobile mode + navigation access) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 lg:px-6">
        <div className="flex items-center gap-1.5 sm:gap-2">
          {isCssRotated && onSwitchView && (
            <div className="mr-1 flex items-center gap-1 border-r border-slate-200 pr-2">
              <button
                type="button"
                onClick={() => onSwitchView('day')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
              >
                Tag
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('list')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
              >
                To-Dos
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('lists')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
              >
                Listen
              </button>
            </div>
          )}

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
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
          <div className="relative ml-1 sm:ml-2">
            <button
              type="button"
              data-week-popover-trigger="true"
              data-popover-owner="datepicker"
              onClick={() => {
                setPopout(null);
                setQuickAdd(null);
                setSubQuickAdd(null);
                setOpenLooseDay(null);
                setDatePickerOpen((v) => !v);
              }}
              className="font-mono-tabular inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-100 sm:text-sm"
              title="Datum, Monat oder Jahr schnell auswählen"
            >
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>{formatWeekRangeLabel(displayedDates)}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>
            {datePickerOpen && (
              <WeekDatePicker
                selectedDate={selectedDate}
                displayedDates={displayedDates}
                todayStr={todayStr}
                onSelectDate={(d) => onSelectDate(d)}
                onClose={() => setDatePickerOpen(false)}
              />
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* 5-Day vs 7-Day Toggle */}
          <div className="flex items-center rounded-lg bg-slate-100 p-0.5">
            {(
              [
                {count: 5 as const, label: '5T'},
                {count: 7 as const, label: '7T'},
              ] as const
            ).map((opt) => (
              <button
                key={opt.count}
                type="button"
                onClick={() => setWeekDaysCount(opt.count)}
                className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors sm:px-2.5 ${
                  weekDaysCount === opt.count
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="sm:hidden">{opt.label}</span>
                <span className="hidden sm:inline">{opt.count} Tage</span>
              </button>
            ))}
          </div>

          {isNarrowPortrait && (
            <button
              type="button"
              onClick={() => setManualPortraitOverride((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Ausrichtung umschalten"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>{isCssRotated ? 'Hoch' : 'Quer'}</span>
            </button>
          )}

          {isCssRotated && onCreateNewEvent && (
            <button
              type="button"
              onClick={onCreateNewEvent}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Termin</span>
            </button>
          )}

          <p className="hidden text-xs text-slate-500 xl:block">
            Zeitleiste links ziehen zum Zoomen · + an Terminen für schnelles To-Do
          </p>
        </div>
      </div>

      {/* Day Column Headers */}
      <div
        className="grid border-b border-slate-200 bg-slate-50/70 pr-[6px]"
        style={gridColsStyle}
      >
        <div
          className="flex items-center justify-center border-r border-slate-200 py-1.5 text-[11px] font-medium text-slate-400"
          title="Links auf der Zeitleiste ziehen, um Stundenhöhe zu ändern"
        >
          Zeit
        </div>
        {displayedDates.map((dateStr, dayIndex) => {
          const isToday = dateStr === todayStr;
          const looseForDay = getLooseTodosForDate(allTodos, dateStr);
          const birthdayTodosForDay = looseForDay.filter((t) => Boolean(t.is_birthday));
          const dayOccs = occurrencesByDate.get(dateStr) || [];
          const openCount = looseForDay.filter(
            (t) => !isTodoCompletedOnDate(completions, t.id, dateStr)
          ).length;
          const isLooseOpen = openLooseDay === dateStr;
          const alignRight = dayIndex >= Math.max(1, displayedDates.length - 2);
          const isLooseDrop =
            dropTarget?.type === 'loose' && dropTarget.dateStr === dateStr;

          return (
            <div
              key={dateStr}
              onDragOver={(e) => {
                if (!draggingTodoId) return;
                e.preventDefault();
                setDropTarget({type: 'loose', dateStr});
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDropTarget((prev) =>
                    prev?.type === 'loose' && prev.dateStr === dateStr ? null : prev
                  );
                }
              }}
              onDrop={async (e) => {
                if (!draggingTodoId && !e.dataTransfer.getData('text/plain')) return;
                e.preventDefault();
                const droppedId =
                  draggingTodoId || e.dataTransfer.getData('text/plain');
                setDraggingTodoId(null);
                setDropTarget(null);
                if (!droppedId) return;
                await onReassignTodo(droppedId, null, null, dateStr);
                markRecentlyMoved(droppedId);
              }}
              className={`relative flex items-center justify-between gap-1 border-r border-slate-200/80 px-1.5 py-1.5 transition-colors last:border-r-0 sm:px-2 sm:py-2 ${
                isLooseDrop ? 'bg-blue-50/70 ring-2 ring-inset ring-blue-500' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => onOpenDay(dateStr)}
                className="flex min-w-0 cursor-pointer items-baseline gap-1 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-slate-200/60"
                title="Tagesansicht öffnen"
              >
                <span
                  className={`text-[11px] font-medium sm:text-xs ${
                    isToday ? 'text-blue-600' : 'text-slate-500'
                  }`}
                >
                  {formatWeekdayShort(dateStr)}
                </span>
                <span
                  className={`font-mono-tabular text-xs font-semibold sm:text-sm ${
                    isToday
                      ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white sm:h-6 sm:w-6'
                      : 'text-slate-900'
                  }`}
                >
                  {formatDayNumber(dateStr)}
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                {birthdayTodosForDay.length > 0 && (
                  <button
                    type="button"
                    data-week-popover-trigger="true"
                    data-popover-owner={`loose:${dateStr}`}
                    onClick={() => {
                      setOpenLooseDay(isLooseOpen ? null : dateStr);
                      setLooseInput('');
                      setAssignPickerTodoId(null);
                      setPopout(null);
                      setQuickAdd(null);
                    }}
                    className="inline-flex shrink-0 items-center justify-center rounded-full bg-rose-100 p-1 text-rose-600 shadow-xs ring-1 ring-rose-300/80 transition-transform hover:scale-110 hover:bg-rose-200"
                    title={`Geburtstag: ${birthdayTodosForDay.map((b) => b.title).join(', ')}`}
                    aria-label={`Geburtstag: ${birthdayTodosForDay.map((b) => b.title).join(', ')}`}
                  >
                    <Cake className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </button>
                )}

                {/* Lose Tages-To-Dos indicator */}
                <button
                  type="button"
                  data-week-popover-trigger="true"
                  data-popover-owner={`loose:${dateStr}`}
                  onClick={() => {
                    setOpenLooseDay(isLooseOpen ? null : dateStr);
                    setLooseInput('');
                    setAssignPickerTodoId(null);
                    setPopout(null);
                    setQuickAdd(null);
                  }}
                  className={`inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 text-[10px] font-medium transition-colors sm:px-1.5 sm:py-1 sm:text-[11px] ${
                    looseForDay.length > 0
                      ? openCount > 0
                        ? 'bg-slate-200/75 text-slate-800 hover:bg-slate-300/70'
                        : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'text-slate-400 hover:bg-slate-200/50 hover:text-slate-600'
                  }`}
                  title="Lose Tages-To-Dos"
                >
                  <ListTodo className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                  {looseForDay.length > 0 && (
                    <span className="font-mono-tabular">{openCount}</span>
                  )}
                </button>
              </div>

              {/* Loose Day Todos Popover */}
              {isLooseOpen && (
                <div
                  data-week-popover="true"
                  style={loosePopoverDrag.dragStyle}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute top-full z-40 mt-1 w-80 rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xl ${
                    alignRight ? 'right-0' : 'left-0'
                  }`}
                >
                  <div
                    onPointerDown={loosePopoverDrag.onDragHandlePointerDown}
                    className="mb-2 flex cursor-grab touch-none items-center justify-between select-none active:cursor-grabbing"
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <GripHorizontal className="h-3.5 w-3.5 text-slate-400" />
                      <span>Tages-To-Dos · {formatDayNumber(dateStr)}.</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        flushWeekDrafts();
                        setOpenLooseDay(null);
                      }}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {looseForDay.length === 0 ? (
                    <p className="py-2 text-xs text-slate-400">
                      Keine losen To-Dos für diesen Tag.
                    </p>
                  ) : (
                    <ul
                      data-rotated-scroll="true"
                      className={`max-h-56 space-y-1.5 overflow-y-auto ${
                        isCssRotated ? 'touch-none' : ''
                      }`}
                    >
                      {looseForDay.map((todo) => {
                        const done = isTodoCompletedOnDate(completions, todo.id, dateStr);
                        const pickerOpen = assignPickerTodoId === `loose::${todo.id}`;
                        const isRenaming = editingTodoId === todo.id;
                        return (
                          <li key={todo.id} className="space-y-1">
                            <div
                              draggable={!isRenaming}
                              onDragStart={(e) => {
                                e.stopPropagation();
                                clearTodoTitleLongPress();
                                setDraggingTodoId(todo.id);
                                e.dataTransfer.setData('text/plain', todo.id);
                                e.dataTransfer.effectAllowed = 'move';
                              }}
                              onDragEnd={() => {
                                setDraggingTodoId(null);
                                setDropTarget(null);
                              }}
                              className={`space-y-1 rounded-lg px-1.5 py-1 hover:bg-slate-50 ${
                                draggingTodoId === todo.id ? 'opacity-50' : ''
                              }`}
                            >
                              <div className="flex items-start gap-1.5">
                                <GripVertical className="mt-1 h-3 w-3 shrink-0 cursor-grab text-slate-400 opacity-60 hover:opacity-100" />
                                <button
                                  type="button"
                                  onClick={() => onToggleTodo(todo.id, dateStr)}
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                    done
                                      ? 'border-blue-600 bg-blue-600 text-white'
                                      : 'border-slate-300 bg-white'
                                  }`}
                                  aria-label="Abhaken"
                                >
                                  {done && <Check className="h-3 w-3" />}
                                </button>

                                {isRenaming ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    value={editingTodoTitle}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => setEditingTodoTitle(e.target.value)}
                                    onBlur={async () => {
                                      const clean = editingTodoTitle.trim();
                                      setEditingTodoId(null);
                                      if (clean && clean !== todo.title && onUpdateTodoFields) {
                                        await onUpdateTodoFields(todo.id, {title: clean});
                                      }
                                    }}
                                    onKeyDown={async (e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const clean = editingTodoTitle.trim();
                                        setEditingTodoId(null);
                                        if (clean && clean !== todo.title && onUpdateTodoFields) {
                                          await onUpdateTodoFields(todo.id, {title: clean});
                                        }
                                      } else if (e.key === 'Escape') {
                                        setEditingTodoId(null);
                                      }
                                    }}
                                    className="min-w-0 flex-1 rounded border border-blue-400 bg-white px-1.5 py-0.5 text-xs text-slate-900 outline-none"
                                  />
                                ) : (
                                  <span
                                    onPointerDown={(e) => startTodoTitleLongPress(e, todo)}
                                    onPointerMove={moveTodoTitleLongPress}
                                    onPointerUp={clearTodoTitleLongPress}
                                    onPointerCancel={clearTodoTitleLongPress}
                                    onContextMenu={(e) => {
                                      if (onUpdateTodoFields) e.preventDefault();
                                    }}
                                    onDoubleClick={(e) => {
                                      if (!onUpdateTodoFields) return;
                                      e.stopPropagation();
                                      clearTodoTitleLongPress();
                                      setEditingTodoId(todo.id);
                                      setEditingTodoTitle(todo.title);
                                    }}
                                    className={`min-w-0 flex-1 cursor-text text-left text-xs break-words whitespace-normal ${
                                      done ? 'text-slate-400 line-through' : 'text-slate-800'
                                    }`}
                                    title="Gedrückt halten oder Doppelklick: Name ändern"
                                  >
                                    {todo.title}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center justify-end gap-0.5 pl-9">
                                {onUpdateTodoFields && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onUpdateTodoFields(todo.id, {
                                          is_starred: !todo.is_starred,
                                        })
                                      }
                                      className={`shrink-0 rounded p-1 ${
                                        todo.is_starred
                                          ? 'text-amber-500 hover:bg-amber-50'
                                          : 'text-slate-300 hover:bg-slate-200/70 hover:text-amber-500'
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
                                        void onUpdateTodoFields(todo.id, {
                                          is_birthday: !todo.is_birthday,
                                        })
                                      }
                                      className={`shrink-0 rounded p-1 ${
                                        todo.is_birthday
                                          ? 'bg-rose-50 text-rose-500 hover:bg-rose-100'
                                          : 'text-slate-300 hover:bg-slate-200/70 hover:text-rose-500'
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
                                  </>
                                )}

                                {onOpenLooseTodoRecurrence && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenLooseTodoRecurrence(todo)}
                                    className={`shrink-0 rounded p-1 hover:bg-slate-200/70 ${
                                      todo.recurrence_rule ? 'text-blue-600' : 'text-slate-400'
                                    }`}
                                    title="Wiederholung einstellen"
                                    aria-label="Wiederholung einstellen"
                                  >
                                    <Repeat className="h-3 w-3" />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  data-week-popover-trigger="true"
                                  onClick={() =>
                                    setAssignPickerTodoId(
                                      pickerOpen ? null : `loose::${todo.id}`
                                    )
                                  }
                                  className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                                  title="Verschieben / Termin zuweisen"
                                  aria-label="Verschieben"
                                >
                                  <ArrowRightLeft className="h-3 w-3" />
                                </button>

                                {onDeleteTodo && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAssignPickerTodoId((prev) =>
                                        prev === `loose::${todo.id}` ? null : prev
                                      );
                                      void onDeleteTodo(todo.id);
                                    }}
                                    className="shrink-0 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                    title="To-Do löschen"
                                    aria-label="To-Do löschen"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {pickerOpen && (
                              <TodoMovePopover
                                todo={todo}
                                defaultDate={dateStr}
                                getOccurrencesForDate={(d) =>
                                  getOccurrencesForDate
                                    ? getOccurrencesForDate(d)
                                    : occurrencesByDate.get(d) || []
                                }
                                onSelectTarget={(evId, subId, targetDate) =>
                                  onReassignTodo(todo.id, evId, subId, targetDate)
                                }
                                onClose={() => setAssignPickerTodoId(null)}
                                popoverDataAttr="week"
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <form
                    className="mt-2.5 flex gap-1.5 border-t border-slate-100 pt-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const clean = looseInput.trim();
                      if (!clean || looseSavingRef.current) return;
                      looseSavingRef.current = true;
                      looseInputRef.current = '';
                      setLooseInput('');
                      try {
                        await onQuickAddLooseTodo(clean, dateStr);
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
                        const clean = looseInput.trim();
                        if (!clean || looseSavingRef.current) return;
                        looseSavingRef.current = true;
                        looseInputRef.current = '';
                        setLooseInput('');
                        try {
                          await onQuickAddLooseTodo(clean, dateStr);
                        } finally {
                          looseSavingRef.current = false;
                        }
                      }}
                      placeholder="Neues Tages-To-Do (Enter / Verlassen speichert)..."
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
                    />
                  </form>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Scrollable 24h Time Grid (touch-none in CSS-rotated mode for custom visual-axis scrolling; touch-pan-y otherwise) */}
      <div
        ref={scrollContainerRef}
        data-rotated-scroll="true"
        className={`relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden ${
          isCssRotated ||
          drag?.mode === 'create' ||
          drag?.mode === 'move' ||
          drag?.mode === 'resize' ||
          drag?.mode === 'zoom'
            ? 'touch-none'
            : 'touch-pan-y'
        }`}
      >
        <div
          ref={gridBodyRef}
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
          className="relative grid select-none"
          style={{...gridColsStyle, height: 24 * hourHeight}}
        >
          {/* Left Time Ruler (Drag vertically to scale hour height) */}
          <div
            data-week-ruler="true"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              const scroller = scrollContainerRef.current;
              const grid = gridBodyRef.current;
              if (!scroller || !grid) return;
              const {relY} = getLogicalCoords(e.clientX, e.clientY);
              const scrollerRect = scroller.getBoundingClientRect();
              const anchorHour = Math.max(0, relY / hourHeight);
              const pointerOffsetInScroller = isCssRotated
                ? scrollerRect.right - e.clientX
                : e.clientY - scrollerRect.top;
              setDrag({
                mode: 'zoom',
                startLogicalY: getLogicalPointerY(e.clientX, e.clientY),
                startHourHeight: hourHeight,
                anchorHour,
                pointerOffsetInScroller,
              });
            }}
            className="relative cursor-ns-resize touch-none border-r border-slate-200 bg-slate-50/95 select-none hover:bg-slate-100"
            title="Nach oben oder unten ziehen, um die Zeitskala zu stauchen oder zu strecken"
          >
            {hours.map((h) => (
              <div
                key={h}
                className="relative border-b border-slate-100"
                style={{height: hourHeight}}
              >
                <span className="font-mono-tabular absolute -top-2 right-1.5 bg-white px-0.5 text-[10px] font-medium text-slate-400">
                  {String(h).padStart(2, '0')}:00
                </span>
              </div>
            ))}
          </div>

          {/* Weekday Columns */}
          {displayedDates.map((dateStr, dayIndex) => {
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
                  if (dismissTapRef.current) return;
                  if ((e.target as HTMLElement).closest('[data-event-block="true"]')) return;
                  if ((e.target as HTMLElement).closest('[data-week-popover="true"]')) return;
                  if ((e.target as HTMLElement).closest('[data-clock-popover="true"]')) return;
                  if (
                    popout ||
                    quickAdd ||
                    subQuickAdd ||
                    openLooseDay ||
                    assignPickerTodoId ||
                    editingTimeOccKey ||
                    editingCatOccKey
                  ) {
                    flushWeekDrafts();
                    setPopout(null);
                    setPopoutShowDone(false);
                    setOpenLooseDay(null);
                    setAssignPickerTodoId(null);
                    setEditingCatOccKey(null);
                    setShowInlineColorWheel(false);
                    return;
                  }
                  const startM = yToMinutes(e.clientX, e.clientY);
                  const startClientX = e.clientX;
                  const startClientY = e.clientY;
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
                      const nextDrag: DragInteraction = {
                        mode: 'create',
                        dayIndex,
                        startMinutes: startM,
                        currentMinutes: startM,
                      };
                      dragRef.current = nextDrag;
                      setDrag(nextDrag);
                    }
                  }, holdMs);

                  pendingCreateRef.current = {
                    dayIndex,
                    dateStr,
                    startClientX,
                    startClientY,
                    startMinutes: startM,
                    pointerType,
                    timerId,
                    activated: false,
                  };
                  setPointerActive(true);
                }}
              >
                {/* Hour lines */}
                {hours.map((h) => (
                  <div
                    key={h}
                    className="border-b border-slate-100"
                    style={{height: hourHeight}}
                  >
                    <div
                      className="border-b border-dotted border-slate-100/80"
                      style={{height: hourHeight / 2}}
                    />
                  </div>
                ))}

                {/* Current Time Red Line */}
                {isToday && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-30 flex items-center"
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

                {/* Drag-to-Create Preview Box */}
                {drag && drag.mode === 'create' && drag.dayIndex === dayIndex && (
                  <div
                    className="pointer-events-none absolute left-1 right-1 z-30 rounded-lg border border-blue-500 bg-blue-500/15 px-2 py-1"
                    style={{
                      top:
                        (Math.min(drag.startMinutes, drag.currentMinutes) / 60) *
                        hourHeight,
                      height: Math.max(
                        12,
                        (Math.max(
                          15,
                          Math.abs(drag.currentMinutes - drag.startMinutes)
                        ) /
                          60) *
                          hourHeight
                      ),
                    }}
                  >
                    <span className="font-mono-tabular text-[11px] font-semibold text-blue-800">
                      {minutesToTimeStr(Math.min(drag.startMinutes, drag.currentMinutes))} –{' '}
                      {minutesToTimeStr(
                        Math.max(
                          Math.min(drag.startMinutes, drag.currentMinutes) + 15,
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

                  const topPx = (occ.startMinutes / 60) * hourHeight;
                  const heightPx = Math.max(
                    22,
                    ((effectiveEndMinutes - occ.startMinutes) / 60) * hourHeight
                  );
                  const isCompact = heightPx < 38;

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

                  const openOccTodos = [...occ.todos]
                    .filter((t) => !isTodoCompletedOnDate(completions, t.id, occ.displayDate))
                    .sort(compareTodosByPriority);
                  const tabItems: Array<
                    | {kind: 'todo'; id: string; label: string; todo: TodoItem}
                    | {kind: 'attachment'; id: string; label: string; att: AttachmentItem}
                  > = [
                    ...openOccTodos.map((t) => ({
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

                  const doneTodoCount = occ.todos.filter((t) =>
                    isTodoCompletedOnDate(completions, t.id, occ.displayDate)
                  ).length;

                  const activePopoutForThis =
                    popout?.occurrenceKey === occ.occurrenceKey ? popout : null;
                  const activeQuickAddForThis =
                    quickAdd?.occurrenceKey === occ.occurrenceKey ? quickAdd : null;
                  const activeSubQuickAddForThis =
                    subQuickAdd?.occurrenceKey === occ.occurrenceKey ? subQuickAdd : null;
                  const isEditingTitle = editingTitleOccKey === occ.occurrenceKey;
                  const isEditingTime = editingTimeOccKey === occ.occurrenceKey;
                  const isEditingCat = editingCatOccKey === occ.occurrenceKey;
                  const isSettingsOpen = settingsMenuOccKey === occ.occurrenceKey;
                  const collapseButtonsToSettings = isCompact || occ.layoutWidthPct < 60;

                  const centerRatio =
                    (dayIndex + (occ.layoutLeftPct + occ.layoutWidthPct / 2) / 100) /
                    displayedDates.length;
                  const popoutLeftSide = centerRatio > 0.52;
                  const popoutBottomAlign = topPx + 380 > 24 * hourHeight;
                  const hasAnyPopoverForThis = Boolean(
                    activePopoutForThis ||
                      activeQuickAddForThis ||
                      activeSubQuickAddForThis ||
                      isEditingTitle ||
                      isEditingTime ||
                      isEditingCat ||
                      isSettingsOpen
                  );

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

                  const isInlineEditing = isEditingTime || isEditingCat;
                  const inlineCardWidth = `max(calc(${occ.layoutWidthPct}% - 12px), 196px)`;
                  const anchorRightEdge =
                    isInlineEditing &&
                    dayIndex === displayedDates.length - 1 &&
                    occ.layoutLeftPct >= 40;
                  const tabPacking = computeTabPacking(
                    heightPx,
                    tabItems.length + 1,
                    isCompact ? 15 : 18,
                    3
                  );

                  const isEventDrop =
                    dropTarget?.type === 'event' &&
                    dropTarget.occurrenceKey === occ.occurrenceKey;

                  return (
                    <div
                      key={occ.occurrenceKey}
                      data-event-block="true"
                      onDragOver={(e) => {
                        if (!draggingTodoId) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setDropTarget({
                          type: 'event',
                          occurrenceKey: occ.occurrenceKey,
                          eventId: occ.event.id,
                          displayDate: occ.displayDate,
                        });
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDropTarget((prev) =>
                            prev?.type === 'event' &&
                            prev.occurrenceKey === occ.occurrenceKey
                              ? null
                              : prev
                          );
                        }
                      }}
                      onDrop={async (e) => {
                        if (!draggingTodoId && !e.dataTransfer.getData('text/plain')) {
                          return;
                        }
                        e.preventDefault();
                        e.stopPropagation();
                        const droppedId =
                          draggingTodoId || e.dataTransfer.getData('text/plain');
                        setDraggingTodoId(null);
                        setDropTarget(null);
                        if (!droppedId) return;
                        await onReassignTodo(
                          droppedId,
                          occ.event.id,
                          null,
                          occ.displayDate
                        );
                        markRecentlyMoved(droppedId);
                      }}
                      className={`group absolute select-none ${
                        isBeingMoved ? 'opacity-35' : 'hover:z-30'
                      } ${hasAnyPopoverForThis ? 'z-40' : ''} ${
                        occ.isCancelled ? 'opacity-70' : ''
                      }`}
                      style={{
                        top: topPx,
                        height: isInlineEditing ? 'auto' : heightPx,
                        minHeight: heightPx,
                        left: anchorRightEdge
                          ? 'auto'
                          : `calc(${occ.layoutLeftPct}% + 2px)`,
                        right: anchorRightEdge ? '10px' : undefined,
                        width: isInlineEditing
                          ? inlineCardWidth
                          : `calc(${occ.layoutWidthPct}% - 12px)`,
                        zIndex: hasAnyPopoverForThis || isEventDrop ? 45 : 10 + occ.layoutZOffset,
                      }}
                    >
                      {/* Main Event Card — Inline Title/Time/Category (desktop) or To-Do popout (mobile) + Drag-to-move */}
                      <div
                        className={`relative flex w-full cursor-grab flex-col overflow-hidden rounded-lg border shadow-xs transition-shadow hover:shadow-md active:cursor-grabbing ${
                          isInlineEditing ? 'min-h-full shadow-xl ring-2 ring-slate-900/20' : 'h-full'
                        } ${isEventDrop ? 'ring-2 ring-blue-500 ring-offset-1 shadow-xl' : ''} ${
                          isCompact && !isInlineEditing
                            ? 'justify-center px-1.5 py-0 sm:px-2'
                            : 'px-1.5 py-1 sm:px-2 sm:py-1'
                        }`}
                        style={{
                          minHeight: heightPx,
                          backgroundColor: cardSurfaceBg,
                          borderColor: cardSurfaceBorder,
                          color: cardSurfaceText,
                        }}
                        onClick={(e) => {
                          if (suppressNextClickRef.current) return;
                          if (
                            (e.target as HTMLElement).closest(
                              'button, input, form, [data-week-popover="true"], [data-no-drag="true"]'
                            )
                          ) {
                            return;
                          }
                          e.stopPropagation();
                          clearSingleClickTimer();
                          toggleEventPopout(occ.occurrenceKey);
                        }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          if (dismissTapRef.current) return;
                          if ((e.target as HTMLElement).closest('[data-no-drag="true"]')) {
                            return;
                          }
                          e.stopPropagation();

                          const pointerMins = yToMinutes(e.clientX, e.clientY);
                          const durationMinutes = occ.endMinutes - occ.startMinutes;
                          const offsetMinutes = Math.max(0, pointerMins - occ.startMinutes);

                          // On touch: short hold (~260ms) enters move mode without blocking page scroll on swipe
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
                                const nextDrag: DragInteraction = {
                                  mode: 'move',
                                  occ,
                                  startClientX,
                                  startClientY,
                                  originDayIndex: dayIndex,
                                  durationMinutes,
                                  offsetMinutes,
                                  currentDayIndex: dayIndex,
                                  currentStartMinutes: occ.startMinutes,
                                  hasMoved: true,
                                };
                                dragRef.current = nextDrag;
                                setDrag(nextDrag);
                              }
                            }, 260);
                            pendingTouchMoveRef.current = {
                              occ,
                              dayIndex,
                              startClientX,
                              startClientY,
                              durationMinutes,
                              offsetMinutes,
                              timerId,
                              activated: false,
                            };
                            setPointerActive(true);
                            return;
                          }

                          const nextDrag: DragInteraction = {
                            mode: 'move',
                            occ,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            originDayIndex: dayIndex,
                            durationMinutes,
                            offsetMinutes,
                            currentDayIndex: dayIndex,
                            currentStartMinutes: occ.startMinutes,
                            hasMoved: false,
                          };
                          dragRef.current = nextDrag;
                          setDrag(nextDrag);
                        }}
                      >
                        {/* Row 1: Category dot (compact) + inline editable Title + meta + direct buttons */}
                        <div className="flex w-full items-center justify-between gap-1">
                          <div
                            className={`flex min-w-0 flex-1 items-baseline gap-1 ${
                              isCompact && isEditingTime ? 'flex-wrap' : 'overflow-hidden'
                            }`}
                          >
                            {isCompact && (
                              <span
                                data-week-popover-trigger={isMobile ? undefined : 'true'}
                                data-popover-owner={isMobile ? undefined : `occ:${occ.occurrenceKey}`}
                                onClick={
                                  isMobile
                                    ? undefined
                                    : (e) => {
                                        if (suppressNextClickRef.current) return;
                                        e.stopPropagation();
                                        scheduleSingleClickPopout(occ.occurrenceKey);
                                      }
                                }
                                onDoubleClick={
                                  isMobile
                                    ? undefined
                                    : (e) => {
                                        if (suppressNextClickRef.current) return;
                                        e.stopPropagation();
                                        clearSingleClickTimer();
                                        setPopout(null);
                                        setQuickAdd(null);
                                        setSubQuickAdd(null);
                                        setOpenLooseDay(null);
                                        setAssignPickerTodoId(null);
                                        setSettingsMenuOccKey(null);
                                        setEditingTitleOccKey(null);
                                        setEditingTimeOccKey(null);
                                        setEditingCatOccKey(
                                          isEditingCat ? null : occ.occurrenceKey
                                        );
                                        setShowInlineColorWheel(false);
                                      }
                                }
                                className={`h-2.5 w-2.5 shrink-0 self-center rounded-full border border-white/50 ${
                                  isMobile ? '' : 'cursor-pointer'
                                }`}
                                style={{backgroundColor: occ.colorHex}}
                                title={
                                  isMobile
                                    ? undefined
                                    : 'Klick: Details · Doppelklick: Kategorie / Farbe ändern'
                                }
                              />
                            )}
                            {isEditingTitle && !isMobile ? (
                              <input
                                type="text"
                                data-no-drag="true"
                                data-week-popover="true"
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
                                className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1 py-0 text-[11px] font-semibold text-slate-900 outline-none focus:border-blue-500 sm:text-xs"
                              />
                            ) : (
                              <span
                                data-week-popover-trigger={isMobile ? undefined : 'true'}
                                data-popover-owner={isMobile ? undefined : `occ:${occ.occurrenceKey}`}
                                onClick={
                                  isMobile
                                    ? undefined
                                    : (e) => {
                                        if (suppressNextClickRef.current) return;
                                        e.stopPropagation();
                                        scheduleSingleClickPopout(occ.occurrenceKey);
                                      }
                                }
                                onDoubleClick={
                                  isMobile
                                    ? undefined
                                    : (e) => {
                                        if (suppressNextClickRef.current) return;
                                        e.stopPropagation();
                                        clearSingleClickTimer();
                                        setPopout(null);
                                        setQuickAdd(null);
                                        setSubQuickAdd(null);
                                        setOpenLooseDay(null);
                                        setAssignPickerTodoId(null);
                                        setSettingsMenuOccKey(null);
                                        setEditingTimeOccKey(null);
                                        setEditingCatOccKey(null);
                                        setEditingTitleVal(occ.title);
                                        setEditingTitleOccKey(occ.occurrenceKey);
                                      }
                                }
                                className={`${isMobile ? '' : 'cursor-pointer '}text-[11px] font-semibold leading-tight sm:text-xs ${
                                  occ.isCancelled ? 'line-through' : ''
                                } ${!isCompact && heightPx >= 46 ? 'line-clamp-2' : 'truncate'}`}
                                style={{flex: '0 1 auto', minWidth: 0}}
                                title={
                                  isMobile
                                    ? undefined
                                    : 'Klick: Details · Doppelklick: Titel bearbeiten'
                                }
                              >
                                {occ.title}
                              </span>
                            )}

                            {isCompact && !isEditingTitle && (
                              <>
                                {isEditingTime ? (
                                  <span
                                    data-no-drag="true"
                                    data-week-popover="true"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-0.5 rounded bg-white/95 px-1 py-0.5 text-[10px] text-slate-900 shadow-xs"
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
                                      className="!border-slate-300 !px-1 !py-0 !text-[10px]"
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
                                      className="!border-slate-300 !px-1 !py-0 !text-[10px]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => commitTimeEdit()}
                                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                      aria-label="Fertig"
                                    >
                                      <Check className="h-2.5 w-2.5" />
                                    </button>
                                  </span>
                                ) : (
                                  <span
                                    data-week-popover-trigger={isMobile ? undefined : 'true'}
                                    data-popover-owner={isMobile ? undefined : `occ:${occ.occurrenceKey}`}
                                    onClick={
                                      isMobile
                                        ? undefined
                                        : (e) => {
                                            if (suppressNextClickRef.current) return;
                                            e.stopPropagation();
                                            scheduleSingleClickPopout(occ.occurrenceKey);
                                          }
                                    }
                                    onDoubleClick={
                                      isMobile
                                        ? undefined
                                        : (e) => {
                                            if (suppressNextClickRef.current) return;
                                            e.stopPropagation();
                                            clearSingleClickTimer();
                                            setPopout(null);
                                            setQuickAdd(null);
                                            setSubQuickAdd(null);
                                            setOpenLooseDay(null);
                                            setAssignPickerTodoId(null);
                                            setSettingsMenuOccKey(null);
                                            setEditingTitleOccKey(null);
                                            setEditingCatOccKey(null);
                                            setEditingStartVal(minutesToTimeStr(occ.startMinutes));
                                            setEditingEndVal(
                                              minutesToTimeStr(occ.endMinutes) === '24:00'
                                                ? '23:59'
                                                : minutesToTimeStr(occ.endMinutes)
                                            );
                                            setEditingTimeOccKey(occ.occurrenceKey);
                                          }
                                    }
                                    className={`font-mono-tabular truncate rounded px-0.5 text-[9px] leading-none sm:text-[10px] ${
                                      isMobile ? '' : 'cursor-pointer hover:bg-black/10'
                                    }`}
                                    style={{
                                      color: cardMutedText,
                                      flex: '0 1000 auto',
                                      minWidth: 0,
                                    }}
                                    title={
                                      isMobile
                                        ? undefined
                                        : 'Klick: Details · Doppelklick: Uhrzeit ändern'
                                    }
                                  >
                                    {minutesToTimeStr(occ.startMinutes)}–
                                    {minutesToTimeStr(effectiveEndMinutes)}
                                  </span>
                                )}
                                {occ.todos.length > 0 && !isEditingTime && (
                                  <span
                                    className="font-mono-tabular truncate text-[9px] leading-none sm:text-[10px]"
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
                                data-week-popover-trigger="true"
                                data-popover-owner={`occ:${occ.occurrenceKey}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPopout(null);
                                  setQuickAdd(null);
                                  setSubQuickAdd(null);
                                  setOpenLooseDay(null);
                                  setAssignPickerTodoId(null);
                                  setEditingTitleOccKey(null);
                                  setEditingTimeOccKey(null);
                                  setEditingCatOccKey(null);
                                  setSettingsMenuOccKey((prev) =>
                                    prev === occ.occurrenceKey ? null : occ.occurrenceKey
                                  );
                                }}
                                className={`relative rounded p-0.5 transition-opacity hover:bg-black/15 ${
                                  isSettingsOpen
                                    ? 'bg-black/15 opacity-100'
                                    : 'opacity-80 hover:opacity-100'
                                }`}
                                title="Optionen (Untertermin, Anhänge, Wiederholung, Löschen)"
                                aria-label="Termin-Optionen"
                                aria-expanded={isSettingsOpen}
                              >
                                <Settings className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                                {(occ.attachments.length > 0 || occ.isRecurring) && (
                                  <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-current" />
                                )}
                              </button>
                            ) : (
                              <>
                                {isCompact && (
                                  <button
                                    type="button"
                                    data-week-popover-trigger="true"
                                    data-popover-owner={`occ:${occ.occurrenceKey}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPopout(null);
                                      setQuickAdd(null);
                                      setOpenLooseDay(null);
                                      setAssignPickerTodoId(null);
                                      setSubQuickAdd(
                                        activeSubQuickAddForThis
                                          ? null
                                          : {
                                              occurrenceKey: occ.occurrenceKey,
                                              title: '',
                                              startTime: '',
                                              endTime: '',
                                            }
                                      );
                                    }}
                                    className="rounded p-0.5 opacity-75 transition-opacity hover:bg-black/15 hover:opacity-100"
                                    title="Untertermin anlegen"
                                    aria-label="Untertermin anlegen"
                                  >
                                    <ListPlus className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenEventAttachments(occ);
                                  }}
                                  className={`inline-flex items-center rounded p-0.5 transition-opacity hover:bg-black/15 ${
                                    occ.attachments.length > 0
                                      ? 'opacity-95'
                                      : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100'
                                  }`}
                                  title="Anhänge & Links verwalten"
                                  aria-label="Anhänge & Links"
                                >
                                  <Paperclip className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenEventRecurrence(occ);
                                  }}
                                  className={`rounded p-0.5 transition-opacity hover:bg-black/15 ${
                                    occ.isRecurring
                                      ? 'opacity-95'
                                      : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100'
                                  }`}
                                  title="Wiederholung einstellen"
                                  aria-label="Wiederholung"
                                >
                                  <Repeat className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onRequestDeleteEvent(occ);
                                  }}
                                  className="rounded p-0.5 opacity-70 transition-opacity hover:bg-red-500/20 hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                                  title="Als ausgefallen markieren oder löschen"
                                  aria-label="Termin entfernen"
                                >
                                  <Trash2 className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Row 2: Secondary meta below title when height allows */}
                        {!isCompact && (
                          <div
                            className="mt-0.5 flex items-center justify-between gap-1 text-[9px] leading-none sm:text-[10px]"
                            style={{color: cardMutedText}}
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-1">
                              {isEditingTime ? (
                                <span
                                  data-no-drag="true"
                                  data-week-popover="true"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-0.5 rounded bg-white/95 px-1 py-0.5 text-[10px] text-slate-900 shadow-xs"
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
                                    className="!border-slate-300 !px-1 !py-0 !text-[10px]"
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
                                    className="!border-slate-300 !px-1 !py-0 !text-[10px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => commitTimeEdit()}
                                    className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                    aria-label="Fertig"
                                  >
                                    <Check className="h-2.5 w-2.5" />
                                  </button>
                                </span>
                              ) : (
                                <span
                                  data-week-popover-trigger={isMobile ? undefined : 'true'}
                                  data-popover-owner={isMobile ? undefined : `occ:${occ.occurrenceKey}`}
                                  onClick={
                                    isMobile
                                      ? undefined
                                      : (e) => {
                                          if (suppressNextClickRef.current) return;
                                          e.stopPropagation();
                                          scheduleSingleClickPopout(occ.occurrenceKey);
                                        }
                                  }
                                  onDoubleClick={
                                    isMobile
                                      ? undefined
                                      : (e) => {
                                          if (suppressNextClickRef.current) return;
                                          e.stopPropagation();
                                          clearSingleClickTimer();
                                          setPopout(null);
                                          setQuickAdd(null);
                                          setSubQuickAdd(null);
                                          setOpenLooseDay(null);
                                          setAssignPickerTodoId(null);
                                          setSettingsMenuOccKey(null);
                                          setEditingTitleOccKey(null);
                                          setEditingCatOccKey(null);
                                          setEditingStartVal(minutesToTimeStr(occ.startMinutes));
                                          setEditingEndVal(
                                            minutesToTimeStr(occ.endMinutes) === '24:00'
                                              ? '23:59'
                                              : minutesToTimeStr(occ.endMinutes)
                                          );
                                          setEditingTimeOccKey(occ.occurrenceKey);
                                        }
                                  }
                                  className={`font-mono-tabular rounded ${
                                    isMobile ? '' : 'cursor-pointer hover:bg-black/10'
                                  }`}
                                  title={
                                    isMobile
                                      ? undefined
                                      : 'Klick: Details · Doppelklick: Uhrzeit ändern'
                                  }
                                >
                                  {minutesToTimeStr(occ.startMinutes)}–
                                  {minutesToTimeStr(effectiveEndMinutes)}
                                </span>
                              )}
                              <span
                                data-week-popover-trigger={isMobile ? undefined : 'true'}
                                data-popover-owner={isMobile ? undefined : `occ:${occ.occurrenceKey}`}
                                onClick={
                                  isMobile
                                    ? undefined
                                    : (e) => {
                                        if (suppressNextClickRef.current) return;
                                        e.stopPropagation();
                                        scheduleSingleClickPopout(occ.occurrenceKey);
                                      }
                                }
                                onDoubleClick={
                                  isMobile
                                    ? undefined
                                    : (e) => {
                                        if (suppressNextClickRef.current) return;
                                        e.stopPropagation();
                                        clearSingleClickTimer();
                                        setPopout(null);
                                        setQuickAdd(null);
                                        setSubQuickAdd(null);
                                        setOpenLooseDay(null);
                                        setAssignPickerTodoId(null);
                                        setSettingsMenuOccKey(null);
                                        setEditingTitleOccKey(null);
                                        setEditingTimeOccKey(null);
                                        setEditingCatOccKey(
                                          isEditingCat ? null : occ.occurrenceKey
                                        );
                                        setShowInlineColorWheel(false);
                                      }
                                }
                                className={`inline-flex items-center gap-0.5 rounded px-0.5 ${
                                  isMobile ? '' : 'cursor-pointer hover:bg-black/10'
                                }`}
                                title={
                                  isMobile
                                    ? undefined
                                    : 'Klick: Details · Doppelklick: Kategorie / Farbe ändern'
                                }
                              >
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full border border-white/40"
                                  style={{backgroundColor: occ.colorHex}}
                                />
                                {occ.categoryName && (
                                  <span className="hidden truncate sm:inline">
                                    {occ.categoryName}
                                  </span>
                                )}
                              </span>
                              {occ.todos.length > 0 && (
                                <span className="font-mono-tabular">
                                  · {doneTodoCount}/{occ.todos.length}
                                </span>
                              )}
                              {occ.isCancelled && <span>· Ausgefallen</span>}
                            </div>

                            {heightPx < 50 && !collapseButtonsToSettings && (
                              <button
                                type="button"
                                data-no-drag="true"
                                data-week-popover-trigger="true"
                                data-popover-owner={`occ:${occ.occurrenceKey}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPopout(null);
                                  setQuickAdd(null);
                                  setOpenLooseDay(null);
                                  setAssignPickerTodoId(null);
                                  setSubQuickAdd(
                                    activeSubQuickAddForThis
                                      ? null
                                      : {
                                          occurrenceKey: occ.occurrenceKey,
                                          title: '',
                                          startTime: '',
                                          endTime: '',
                                        }
                                  );
                                }}
                                className="inline-flex shrink-0 items-center gap-0.5 rounded p-0.5 opacity-75 hover:bg-black/15 hover:opacity-100"
                                title="Untertermin unter Uhrzeit anlegen"
                                aria-label="Untertermin anlegen"
                              >
                                <ListPlus className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                              </button>
                            )}
                          </div>
                        )}

                        {/* Small + Untertermin icon directly under time */}
                        {heightPx >= 50 && (
                          <div className="mt-0.5 flex items-center">
                            <button
                              type="button"
                              data-no-drag="true"
                              data-week-popover-trigger="true"
                              data-popover-owner={`occ:${occ.occurrenceKey}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPopout(null);
                                setQuickAdd(null);
                                setOpenLooseDay(null);
                                setAssignPickerTodoId(null);
                                setSubQuickAdd(
                                  activeSubQuickAddForThis
                                    ? null
                                    : {
                                        occurrenceKey: occ.occurrenceKey,
                                        title: '',
                                        startTime: '',
                                        endTime: '',
                                      }
                                );
                              }}
                              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] opacity-75 transition-opacity hover:bg-black/15 hover:opacity-100"
                              style={{color: cardMutedText}}
                              title="Untertermin anlegen"
                              aria-label="Untertermin anlegen"
                            >
                              <ListPlus className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                        {/* Inline Category & Color Picker directly inside the event card */}
                        {isEditingCat && (
                          <div
                            data-no-drag="true"
                            data-week-popover="true"
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1 rounded-md border border-black/15 bg-black/10 p-1.5 text-[10px]"
                          >
                            <div className="mb-1 flex items-center justify-between gap-1">
                              <span className="font-semibold opacity-90">
                                Kategorie
                              </span>
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => setShowInlineColorWheel((v) => !v)}
                                  className="rounded p-0.5 hover:bg-black/15"
                                  title="Farbenrad"
                                >
                                  <Palette className="h-3 w-3" />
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
                                  <X className="h-3 w-3" />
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
                                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                      active
                                        ? 'border-slate-900 bg-slate-900 text-white'
                                        : 'border-white/50 bg-white/90 text-slate-900 hover:bg-white'
                                    }`}
                                  >
                                    <span
                                      className="h-2 w-2 rounded-full"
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
                                className="rounded border border-white/50 bg-white/85 px-1.5 py-0.5 text-[10px] text-slate-800 hover:bg-white"
                              >
                                Keine
                              </button>
                            </div>
                            {showInlineColorWheel && (
                              <div className="mt-1.5 flex justify-center rounded bg-white/95 p-1.5">
                                <ColorWheel
                                  value={occ.event.custom_color || occ.colorHex}
                                  onChange={(hex) =>
                                    void onUpdateEventDetails(occ, {
                                      category_id: null,
                                      custom_color: hex,
                                    })
                                  }
                                  size={108}
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {/* Inline sub-event creation directly inside spacious event blocks (auto-saves without save button) */}
                        {activeSubQuickAddForThis && heightPx >= 110 && (
                          <form
                            data-no-drag="true"
                            data-week-popover="true"
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1 space-y-1 rounded-md border border-black/15 bg-white/95 p-1.5 text-slate-900 shadow-sm"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const hasAny = Boolean(
                                activeSubQuickAddForThis.title.trim() ||
                                  activeSubQuickAddForThis.startTime.trim() ||
                                  activeSubQuickAddForThis.endTime.trim()
                              );
                              if (!hasAny) return;
                              subQuickAddRef.current = null;
                              setSubQuickAdd(null);
                              await onCreateSubEvent(
                                occ.event.id,
                                activeSubQuickAddForThis.title.trim() || 'Untertermin',
                                activeSubQuickAddForThis.startTime || undefined,
                                activeSubQuickAddForThis.endTime || undefined
                              );
                            }}
                          >
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                value={activeSubQuickAddForThis.title}
                                onChange={(e) =>
                                  setSubQuickAdd((prev) =>
                                    prev ? {...prev, title: e.target.value} : prev
                                  )
                                }
                                placeholder="Untertermin..."
                                className="min-w-0 flex-1 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] outline-none focus:border-blue-500"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  subQuickAddRef.current = null;
                                  setSubQuickAdd(null);
                                }}
                                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                title="Verwerfen"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          </form>
                        )}

                        {heightPx >= 70 && occ.subEvents.length > 0 && (
                          <div className="mt-1 space-y-0.5 overflow-hidden">
                            {occ.subEvents.slice(0, 3).map((se) => {
                              const isSubDrop =
                                dropTarget?.type === 'sub' &&
                                dropTarget.occurrenceKey === occ.occurrenceKey &&
                                dropTarget.subEventId === se.id;
                              return (
                                <div
                                  key={se.id}
                                  onDragOver={(e) => {
                                    if (!draggingTodoId) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDropTarget({
                                      type: 'sub',
                                      occurrenceKey: occ.occurrenceKey,
                                      eventId: occ.event.id,
                                      subEventId: se.id,
                                      displayDate: occ.displayDate,
                                    });
                                  }}
                                  onDrop={async (e) => {
                                    if (
                                      !draggingTodoId &&
                                      !e.dataTransfer.getData('text/plain')
                                    ) {
                                      return;
                                    }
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
                                      occ.displayDate
                                    );
                                    markRecentlyMoved(droppedId);
                                  }}
                                  className={`truncate rounded px-1 py-0.5 text-[10px] transition-all ${
                                    isSubDrop ? 'ring-2 ring-white bg-black/25' : ''
                                  }`}
                                  style={{backgroundColor: theme.subEventBg}}
                                >
                                  {se.title}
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
                                  const nextDrag: DragInteraction = {
                                    mode: 'resize',
                                    occ,
                                    currentEndMinutes: occ.endMinutes,
                                    hasResized: false,
                                  };
                                  dragRef.current = nextDrag;
                                  setDrag(nextDrag);
                                }
                              }, 320);
                              pendingTouchResizeRef.current = {
                                occ,
                                startClientX,
                                startClientY,
                                timerId,
                                activated: false,
                              };
                              setPointerActive(true);
                              return;
                            }
                            const nextDrag: DragInteraction = {
                              mode: 'resize',
                              occ,
                              currentEndMinutes: occ.endMinutes,
                              hasResized: false,
                            };
                            dragRef.current = nextDrag;
                            setDrag(nextDrag);
                          }}
                          className={`absolute bottom-0 left-0 right-0 h-2.5 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100 ${
                            drag?.mode === 'resize' && drag.occ.occurrenceKey === occ.occurrenceKey
                              ? 'touch-none'
                              : ''
                          }`}
                          title="Länge anpassen (am Handy gedrückt halten und ziehen)"
                        >
                          <div className="mx-auto mt-1 h-0.5 w-6 rounded-full bg-current opacity-60" />
                        </div>
                      </div>

                      {/* Right-Edge Tab Plättchen + "+" Quick-Add Button (register-style overlap without shrinking) */}
                      <div
                        data-no-drag="true"
                        className="absolute -right-2.5 z-20 flex flex-col sm:-right-3"
                        style={{top: tabPacking.topOffsetPx}}
                      >
                        {tabItems.map((item, idx) => {
                          const isActive =
                            activePopoutForThis !== null &&
                            (!activePopoutForThis.focusedItemId ||
                              activePopoutForThis.focusedItemId === item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              data-week-popover-trigger="true"
                              data-popover-owner={`occ:${occ.occurrenceKey}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setQuickAdd(null);
                                setSubQuickAdd(null);
                                setOpenLooseDay(null);
                                setAssignPickerTodoId(null);
                                if (
                                  popout?.occurrenceKey === occ.occurrenceKey &&
                                  popout?.focusedItemId === item.id
                                ) {
                                  setPopout(null);
                                } else {
                                  setPopoutShowDone(false);
                                  setPopout({
                                    occurrenceKey: occ.occurrenceKey,
                                    focusedItemId: item.id,
                                  });
                                }
                              }}
                              style={{
                                backgroundColor: isActive ? theme.base : theme.lightBg,
                                borderColor: theme.surfaceBorder,
                                color: isActive ? theme.surfaceText : theme.lightText,
                                height: tabPacking.tabHeight,
                                marginTop: idx === 0 ? 0 : tabPacking.marginTopPx,
                                zIndex: idx + 1,
                              }}
                              className={`relative flex w-3.5 justify-center rounded-r-md border text-[9px] font-bold transition-transform hover:z-30 hover:translate-x-0.5 sm:w-4 ${
                                tabPacking.isOverlapping
                                  ? 'items-start pt-[2px] shadow-[0_-1px_2px_rgba(0,0,0,0.14)]'
                                  : 'items-center shadow-xs'
                              }`}
                              title={item.label}
                            >
                              {item.kind === 'todo' ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              ) : (
                                <FileText className="h-2.5 w-2.5" />
                              )}
                            </button>
                          );
                        })}

                        {/* Quick-add Todo "+" button */}
                        <button
                          type="button"
                          data-week-popover-trigger="true"
                          data-popover-owner={`occ:${occ.occurrenceKey}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPopout(null);
                            setSubQuickAdd(null);
                            setOpenLooseDay(null);
                            setAssignPickerTodoId(null);
                            if (activeQuickAddForThis) {
                              setQuickAdd(null);
                            } else {
                              setQuickAdd({
                                occurrenceKey: occ.occurrenceKey,
                                subEventId: '',
                                title: '',
                              });
                            }
                          }}
                          style={{
                            backgroundColor: activeQuickAddForThis
                              ? theme.base
                              : darkMode
                              ? '#1E293B'
                              : '#FFFFFF',
                            borderColor: theme.surfaceBorder,
                            color: activeQuickAddForThis
                              ? theme.surfaceText
                              : darkMode
                              ? theme.lightBg
                              : theme.lightText,
                            height: tabPacking.tabHeight,
                            marginTop: tabItems.length > 0 ? tabPacking.marginTopPx : 0,
                            zIndex: tabItems.length + 1,
                          }}
                          className={`relative flex w-3.5 items-center justify-center rounded-r-md border text-[10px] font-bold transition-transform hover:z-30 hover:translate-x-0.5 sm:w-4 ${
                            tabPacking.isOverlapping
                              ? 'shadow-[0_-1px_2px_rgba(0,0,0,0.14)]'
                              : 'shadow-xs'
                          }`}
                          title="Neues To-Do für diesen Termin oder Untertermin"
                          aria-label="To-Do hinzufügen"
                        >
                          <Plus className="h-2.5 w-2.5" />
                        </button>
                      </div>

                      {/* Settings Dropdown Menu for compact / narrow event cards */}
                      {isSettingsOpen && (
                        <div
                          data-no-drag="true"
                          data-week-popover="true"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute z-50 w-44 rounded-xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-2xl ${
                            popoutLeftSide ? 'right-0' : 'left-0'
                          } ${
                            topPx + 175 > 24 * hourHeight
                              ? 'bottom-full mb-1'
                              : 'top-full mt-1'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSettingsMenuOccKey(null);
                              setSubQuickAdd({
                                occurrenceKey: occ.occurrenceKey,
                                title: '',
                                startTime: '',
                                endTime: '',
                              });
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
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
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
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
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium hover:bg-slate-100 ${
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
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Termin entfernen</span>
                          </button>
                        </div>
                      )}

                      {/* Quick-Add Sub-Event Popover (for compact cards, analog clock + auto-save without save button) */}
                      {activeSubQuickAddForThis && heightPx < 110 && (
                        <div
                          data-no-drag="true"
                          data-week-popover="true"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute top-full z-50 mt-1 w-64 rounded-xl border bg-white p-3 text-slate-900 shadow-2xl ${
                            popoutLeftSide ? 'right-0' : 'left-0'
                          }`}
                          style={{
                            borderColor: theme.lightBorder,
                            ...subQuickAddDrag.dragStyle,
                          }}
                        >
                          <div
                            onPointerDown={subQuickAddDrag.onDragHandlePointerDown}
                            className="mb-2 flex cursor-grab touch-none items-center justify-between gap-2 select-none active:cursor-grabbing"
                          >
                            <span
                              className="inline-flex min-w-0 items-center gap-1 truncate text-xs font-semibold"
                              style={{color: darkMode ? theme.lightBg : theme.lightText}}
                            >
                              <GripHorizontal className="h-3.5 w-3.5 shrink-0 opacity-60" />
                              <span className="truncate">Untertermin für {occ.title}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                subQuickAddRef.current = null;
                                setSubQuickAdd(null);
                              }}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Verwerfen"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <form
                            className="space-y-2"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const hasAny = Boolean(
                                activeSubQuickAddForThis.title.trim() ||
                                  activeSubQuickAddForThis.startTime.trim() ||
                                  activeSubQuickAddForThis.endTime.trim()
                              );
                              if (!hasAny) return;
                              subQuickAddRef.current = null;
                              setSubQuickAdd(null);
                              await onCreateSubEvent(
                                occ.event.id,
                                activeSubQuickAddForThis.title.trim() || 'Untertermin',
                                activeSubQuickAddForThis.startTime || undefined,
                                activeSubQuickAddForThis.endTime || undefined
                              );
                            }}
                          >
                            <input
                              type="text"
                              autoFocus
                              value={activeSubQuickAddForThis.title}
                              onChange={(e) =>
                                setSubQuickAdd((prev) =>
                                  prev ? {...prev, title: e.target.value} : prev
                                )
                              }
                              placeholder="Name des Untertermins..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <ClockTimePicker
                                compact
                                allowEmpty
                                value={activeSubQuickAddForThis.startTime}
                                onChange={(val) =>
                                  setSubQuickAdd((prev) =>
                                    prev ? {...prev, startTime: val} : prev
                                  )
                                }
                                ariaLabel="Startzeit Untertermin"
                                className="w-full"
                              />
                              <ClockTimePicker
                                compact
                                allowEmpty
                                value={activeSubQuickAddForThis.endTime}
                                onChange={(val) =>
                                  setSubQuickAdd((prev) =>
                                    prev ? {...prev, endTime: val} : prev
                                  )
                                }
                                ariaLabel="Endzeit Untertermin"
                                className="w-full"
                              />
                            </div>
                          </form>
                        </div>
                      )}

                      {/* Quick-Add Todo Popover (auto-saves without save button) */}
                      {activeQuickAddForThis && (
                        <div
                          data-no-drag="true"
                          data-week-popover="true"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute top-full z-50 mt-1 w-64 rounded-xl border bg-white p-3 text-slate-900 shadow-2xl ${
                            popoutLeftSide ? 'right-0' : 'left-0'
                          }`}
                          style={{
                            borderColor: theme.lightBorder,
                            ...quickAddDrag.dragStyle,
                          }}
                        >
                          <div
                            onPointerDown={quickAddDrag.onDragHandlePointerDown}
                            className="mb-2 flex cursor-grab touch-none items-center justify-between gap-2 select-none active:cursor-grabbing"
                          >
                            <span
                              className="inline-flex min-w-0 items-center gap-1 truncate text-xs font-semibold"
                              style={{color: darkMode ? theme.lightBg : theme.lightText}}
                            >
                              <GripHorizontal className="h-3.5 w-3.5 shrink-0 opacity-60" />
                              <span className="truncate">To-Do für {occ.title}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                quickAddRef.current = null;
                                setQuickAdd(null);
                              }}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Verwerfen"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <form
                            className="space-y-2"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const clean = activeQuickAddForThis.title.trim();
                              if (!clean) return;
                              const subId = activeQuickAddForThis.subEventId || null;
                              quickAddRef.current = null;
                              setQuickAdd(null);
                              await onCreateEventTodo(occ.event.id, subId, clean);
                            }}
                          >
                            <input
                              type="text"
                              autoFocus
                              value={activeQuickAddForThis.title}
                              onChange={(e) =>
                                setQuickAdd((prev) =>
                                  prev ? {...prev, title: e.target.value} : prev
                                )
                              }
                              placeholder="To-Do eingeben (Enter / wegklicken speichert)..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                            />

                            {occ.subEvents.length > 0 && (
                              <div className="space-y-1">
                                <span className="block text-[10px] font-medium text-slate-500">
                                  Bereich wählen:
                                </span>
                                <div className="flex flex-wrap gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQuickAdd((prev) =>
                                        prev ? {...prev, subEventId: ''} : prev
                                      )
                                    }
                                    className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                                      activeQuickAddForThis.subEventId === ''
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
                                        setQuickAdd((prev) =>
                                          prev ? {...prev, subEventId: se.id} : prev
                                        )
                                      }
                                      className={`max-w-full truncate rounded-md border px-2 py-1 text-[11px] font-medium ${
                                        activeQuickAddForThis.subEventId === se.id
                                          ? 'border-slate-900 bg-slate-900 text-white'
                                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      {se.title}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </form>
                        </div>
                      )}

                      {/* Side Modal next to event (or bottom sheet in portrait mobile) showing To-Dos, Attachments & Title/Time/Category editing */}
                      {activePopoutForThis && (
                        <div
                          data-no-drag="true"
                          data-week-popover="true"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          style={popoutDrag.dragStyle}
                          className={
                            isNarrowPortrait && !isCssRotated
                              ? 'fixed inset-x-3 bottom-3 z-50 flex max-h-[72vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl'
                              : `absolute z-50 flex max-h-[min(420px,calc(100vw-48px))] w-72 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:w-80 ${
                                  popoutBottomAlign ? 'bottom-0' : 'top-0'
                                } ${popoutLeftSide ? 'right-full mr-2' : 'left-full ml-3.5'}`
                          }
                        >
                          {(() => {
                            const sortedTodos = [...occ.todos].sort(compareTodosByPriority);
                            const openTodos = sortedTodos.filter(
                              (t) =>
                                !isTodoCompletedOnDate(completions, t.id, occ.displayDate)
                            );
                            const doneTodos = sortedTodos.filter((t) =>
                              isTodoCompletedOnDate(completions, t.id, occ.displayDate)
                            );

                            const renderModalTodo = (todo: TodoItem, done: boolean) => {
                              const sub = todo.sub_event_id
                                ? occ.subEvents.find((s) => s.id === todo.sub_event_id)
                                : null;
                              const pickerOpen =
                                assignPickerTodoId === `pop::${todo.id}`;
                              const isClickedFocus =
                                activePopoutForThis.focusedItemId === todo.id;
                              const isRecent = recentlyMovedTodoId === todo.id;
                              const isRenaming = editingTodoId === todo.id;

                              return (
                                <div
                                  key={todo.id}
                                  draggable={!isRenaming}
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    clearTodoTitleLongPress();
                                    setDraggingTodoId(todo.id);
                                    e.dataTransfer.setData('text/plain', todo.id);
                                    e.dataTransfer.effectAllowed = 'move';
                                  }}
                                  onDragEnd={() => {
                                    setDraggingTodoId(null);
                                    setDropTarget(null);
                                  }}
                                  className={`space-y-1.5 rounded-lg border p-2 transition-all ${
                                    isRecent
                                      ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-500'
                                      : isClickedFocus
                                        ? 'ring-2 ring-blue-300/80'
                                        : ''
                                  } ${draggingTodoId === todo.id ? 'opacity-50' : ''}`}
                                  style={{
                                    backgroundColor: isRecent ? undefined : theme.lightBg,
                                    borderColor: isRecent ? undefined : theme.lightBorder,
                                    color: isRecent ? undefined : theme.lightText,
                                  }}
                                >
                                  {sub && (
                                    <div
                                      className={`text-[10px] font-medium ${
                                        isRecent ? 'text-slate-500' : 'opacity-75'
                                      }`}
                                    >
                                      Untertermin: {sub.title}
                                    </div>
                                  )}
                                  <div className="flex min-w-0 items-start gap-1.5 text-left">
                                    <GripVertical className="mt-1 h-3 w-3 shrink-0 cursor-grab opacity-45 hover:opacity-100" />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onToggleTodo(todo.id, occ.displayDate)
                                      }
                                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                        done
                                          ? 'border-blue-600 bg-blue-600 text-white'
                                          : 'border-slate-400 bg-white'
                                      }`}
                                      aria-label="Abhaken"
                                    >
                                      {done && <Check className="h-3 w-3" />}
                                    </button>

                                    {isRenaming ? (
                                      <input
                                        type="text"
                                        autoFocus
                                        value={editingTodoTitle}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={(e) => setEditingTodoTitle(e.target.value)}
                                        onBlur={async () => {
                                          const clean = editingTodoTitle.trim();
                                          setEditingTodoId(null);
                                          if (
                                            clean &&
                                            clean !== todo.title &&
                                            onUpdateTodoFields
                                          ) {
                                            await onUpdateTodoFields(todo.id, {
                                              title: clean,
                                            });
                                          }
                                        }}
                                        onKeyDown={async (e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            const clean = editingTodoTitle.trim();
                                            setEditingTodoId(null);
                                            if (
                                              clean &&
                                              clean !== todo.title &&
                                              onUpdateTodoFields
                                            ) {
                                              await onUpdateTodoFields(todo.id, {
                                                title: clean,
                                              });
                                            }
                                          } else if (e.key === 'Escape') {
                                            setEditingTodoId(null);
                                          }
                                        }}
                                        className="min-w-0 flex-1 rounded border border-blue-400 bg-white px-1.5 py-0.5 text-xs font-medium text-slate-900 outline-none"
                                      />
                                    ) : (
                                      <span
                                        onPointerDown={(e) => startTodoTitleLongPress(e, todo)}
                                        onPointerMove={moveTodoTitleLongPress}
                                        onPointerUp={clearTodoTitleLongPress}
                                        onPointerCancel={clearTodoTitleLongPress}
                                        onContextMenu={(e) => {
                                          if (onUpdateTodoFields) e.preventDefault();
                                        }}
                                        onDoubleClick={(e) => {
                                          if (!onUpdateTodoFields) return;
                                          e.stopPropagation();
                                          clearTodoTitleLongPress();
                                          setEditingTodoId(todo.id);
                                          setEditingTodoTitle(todo.title);
                                        }}
                                        className={`min-w-0 flex-1 cursor-text text-xs font-medium break-words whitespace-normal ${
                                          done
                                            ? 'line-through opacity-55'
                                            : isRecent
                                              ? 'text-slate-900'
                                              : ''
                                        }`}
                                        title="Gedrückt halten oder Doppelklick: Name ändern"
                                      >
                                        {todo.title}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center justify-end gap-1 pl-9">
                                    {onUpdateTodoFields && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void onUpdateTodoFields(todo.id, {
                                              is_starred: !todo.is_starred,
                                            })
                                          }
                                          className={`rounded p-1 ${
                                            todo.is_starred
                                              ? 'text-amber-500 hover:bg-black/10'
                                              : isRecent
                                                ? 'text-slate-400 hover:bg-white/70 hover:text-amber-500'
                                                : 'opacity-45 hover:bg-black/10 hover:opacity-100 hover:text-amber-600'
                                          }`}
                                          title={
                                            todo.is_starred
                                              ? 'Stern entfernen'
                                              : 'Mit Stern markieren'
                                          }
                                          aria-label="Stern umschalten"
                                        >
                                          <Star
                                            className="h-3.5 w-3.5"
                                            fill={todo.is_starred ? 'currentColor' : 'none'}
                                          />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            markRecentlyMoved(todo.id);
                                            void onUpdateTodoFields(todo.id, {
                                              priority: nextTodoPriority(todo.priority),
                                            });
                                          }}
                                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                            getPriorityMeta(todo.priority).className
                                          }`}
                                          title="Priorität wechseln (Niedrig → Mittel → Hoch)"
                                        >
                                          {getPriorityMeta(todo.priority).shortLabel}
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAssignPickerTodoId(
                                          pickerOpen ? null : `pop::${todo.id}`
                                        )
                                      }
                                      className={`shrink-0 rounded p-1 ${
                                        isRecent
                                          ? 'text-slate-500 hover:bg-white/70 hover:text-slate-900'
                                          : 'opacity-65 hover:bg-black/10 hover:opacity-100'
                                      }`}
                                      title="Anderem Termin / Untertermin zuweisen"
                                      aria-label="Zuweisen"
                                    >
                                      <ArrowRightLeft className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  {pickerOpen && (
                                    <TodoMovePopover
                                      todo={todo}
                                      defaultDate={occ.displayDate}
                                      getOccurrencesForDate={(d) =>
                                        getOccurrencesForDate
                                          ? getOccurrencesForDate(d)
                                          : occurrencesByDate.get(d) || []
                                      }
                                      onSelectTarget={(evId, subId, targetDate) =>
                                        onReassignTodo(todo.id, evId, subId, targetDate)
                                      }
                                      onClose={() => setAssignPickerTodoId(null)}
                                      popoverDataAttr="week"
                                    />
                                  )}
                                </div>
                              );
                            };

                            return (
                              <>
                                {/* Header (with inline Title, Time & Category/Color editing) */}
                                <div
                                  onPointerDown={popoutDrag.onDragHandlePointerDown}
                                  className={`border-b border-slate-200 px-3 py-2.5 select-none ${
                                    popoutDrag.isDragDisabled
                                      ? ''
                                      : 'cursor-grab touch-none active:cursor-grabbing'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex min-w-0 flex-1 items-start gap-2">
                                      {!popoutDrag.isDragDisabled && (
                                        <GripHorizontal className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
                                      )}
                                      <div className="min-w-0 flex-1">
                                        {popoutEditField === 'title' ? (
                                          <input
                                            type="text"
                                            autoFocus
                                            value={popoutTitleVal}
                                            onChange={(e) => setPopoutTitleVal(e.target.value)}
                                            onBlur={async () => {
                                              const clean = popoutTitleVal.trim();
                                              setPopoutEditField(null);
                                              if (clean && clean !== occ.title) {
                                                await onUpdateEventDetails(occ, {title: clean});
                                              }
                                            }}
                                            onKeyDown={async (e) => {
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                const clean = popoutTitleVal.trim();
                                                setPopoutEditField(null);
                                                if (clean && clean !== occ.title) {
                                                  await onUpdateEventDetails(occ, {title: clean});
                                                }
                                              } else if (e.key === 'Escape') {
                                                setPopoutEditField(null);
                                              }
                                            }}
                                            className="w-full rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500"
                                          />
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setPopoutTitleVal(occ.title);
                                              setPopoutEditField('title');
                                              setPopoutColorWheel(false);
                                            }}
                                            className="-mx-1 block max-w-full truncate rounded px-1 py-0.5 text-left text-xs font-semibold text-slate-900 hover:bg-slate-100"
                                            title="Klicken: Titel bearbeiten"
                                          >
                                            {occ.title}
                                          </button>
                                        )}

                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                          {popoutEditField === 'time' ? (
                                            <div className="flex items-center gap-1">
                                              <ClockTimePicker
                                                compact
                                                hideIcon
                                                value={popoutStartVal}
                                                onChange={(nextStart) => {
                                                  setPopoutStartVal(nextStart);
                                                  if (
                                                    nextStart &&
                                                    popoutEndVal &&
                                                    popoutEndVal > nextStart
                                                  ) {
                                                    onMoveOrResize(
                                                      occ.event,
                                                      occ.originalDate,
                                                      dateAndTimeToIso(
                                                        occ.displayDate,
                                                        nextStart
                                                      ),
                                                      dateAndTimeToIso(
                                                        occ.displayDate,
                                                        popoutEndVal
                                                      )
                                                    );
                                                  }
                                                }}
                                                ariaLabel="Startzeit"
                                                className="!border-slate-300 !px-1.5 !py-0.5 !text-[10px]"
                                              />
                                              <span>–</span>
                                              <ClockTimePicker
                                                compact
                                                hideIcon
                                                value={popoutEndVal}
                                                onChange={(nextEnd) => {
                                                  setPopoutEndVal(nextEnd);
                                                  if (
                                                    popoutStartVal &&
                                                    nextEnd &&
                                                    nextEnd > popoutStartVal
                                                  ) {
                                                    onMoveOrResize(
                                                      occ.event,
                                                      occ.originalDate,
                                                      dateAndTimeToIso(
                                                        occ.displayDate,
                                                        popoutStartVal
                                                      ),
                                                      dateAndTimeToIso(
                                                        occ.displayDate,
                                                        nextEnd
                                                      )
                                                    );
                                                  }
                                                }}
                                                ariaLabel="Endzeit"
                                                className="!border-slate-300 !px-1.5 !py-0.5 !text-[10px]"
                                              />
                                              <button
                                                type="button"
                                                onClick={() => setPopoutEditField(null)}
                                                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                                aria-label="Fertig"
                                              >
                                                <Check className="h-3 w-3" />
                                              </button>
                                            </div>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setPopoutStartVal(
                                                  minutesToTimeStr(occ.startMinutes)
                                                );
                                                setPopoutEndVal(
                                                  minutesToTimeStr(occ.endMinutes) === '24:00'
                                                    ? '23:59'
                                                    : minutesToTimeStr(occ.endMinutes)
                                                );
                                                setPopoutEditField('time');
                                                setPopoutColorWheel(false);
                                              }}
                                              className="font-mono-tabular -ml-1 rounded px-1 py-0.5 hover:bg-slate-100"
                                              title="Klicken: Uhrzeit ändern"
                                            >
                                              {minutesToTimeStr(occ.startMinutes)}–
                                              {minutesToTimeStr(occ.endMinutes)}
                                            </button>
                                          )}

                                          <button
                                            type="button"
                                            onClick={() => {
                                              setPopoutEditField(
                                                popoutEditField === 'cat' ? null : 'cat'
                                              );
                                              setPopoutColorWheel(false);
                                            }}
                                            className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100"
                                            title="Klicken: Kategorie / Farbe ändern"
                                          >
                                            <span
                                              className="h-2 w-2 shrink-0 rounded-full"
                                              style={{backgroundColor: occ.colorHex}}
                                            />
                                            <span className="max-w-[110px] truncate">
                                              {occ.categoryName || 'Kategorie'}
                                            </span>
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPopout(null);
                                        setAssignPickerTodoId(null);
                                      }}
                                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                      aria-label="Schließen"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  {popoutEditField === 'cat' && (
                                    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                                      <div className="mb-1.5 flex items-center justify-between">
                                        <span className="text-[11px] font-semibold text-slate-600">
                                          Kategorie &amp; Farbe
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => setPopoutColorWheel((v) => !v)}
                                          className="rounded p-1 text-slate-500 hover:bg-slate-200/70"
                                          title="Farbenrad"
                                        >
                                          <Palette className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                      <div className="flex flex-wrap gap-1">
                                        {categories.map((cat) => {
                                          const active =
                                            occ.event.category_id === cat.id &&
                                            !occ.event.custom_color;
                                          return (
                                            <button
                                              key={cat.id}
                                              type="button"
                                              onClick={async () => {
                                                await onUpdateEventDetails(occ, {
                                                  category_id: cat.id,
                                                  custom_color: null,
                                                });
                                                setPopoutEditField(null);
                                                setPopoutColorWheel(false);
                                              }}
                                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                                                active
                                                  ? 'border-slate-900 bg-slate-900 text-white'
                                                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                              }`}
                                            >
                                              <span
                                                className="h-2 w-2 rounded-full"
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
                                            setPopoutEditField(null);
                                            setPopoutColorWheel(false);
                                          }}
                                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                                        >
                                          Keine
                                        </button>
                                      </div>
                                      {popoutColorWheel && (
                                        <div className="mt-2 flex justify-center border-t border-slate-200 pt-2">
                                          <ColorWheel
                                            value={occ.event.custom_color || occ.colorHex}
                                            onChange={(hex) =>
                                              void onUpdateEventDetails(occ, {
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

                                {/* Scrollable Content: All Todos + All Attachments */}
                                <div
                                  data-rotated-scroll="true"
                                  className={`flex-1 space-y-3 overflow-y-auto p-3 ${
                                    isCssRotated ? 'touch-none' : ''
                                  }`}
                                >
                                  <section>
                                    <div className="mb-1.5 flex items-center justify-between">
                                      <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                        To-Dos ({sortedTodos.length})
                                      </h4>
                                      <span className="font-mono-tabular text-[10px] text-slate-400">
                                        {doneTodos.length}/{sortedTodos.length} erledigt
                                      </span>
                                    </div>

                                    {sortedTodos.length === 0 ? (
                                      <p className="rounded-lg border border-dashed border-slate-200 py-2 text-center text-[11px] text-slate-400">
                                        Noch keine To-Dos.
                                      </p>
                                    ) : (
                                      <div className="space-y-1.5">
                                        {openTodos.map((t) => renderModalTodo(t, false))}

                                        {doneTodos.length > 0 && (
                                          <div className="mt-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70">
                                            <button
                                              type="button"
                                              onClick={() => setPopoutShowDone((v) => !v)}
                                              className="flex w-full items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-500 hover:text-slate-800"
                                            >
                                              {popoutShowDone ? (
                                                <ChevronDown className="h-3 w-3" />
                                              ) : (
                                                <ChevronRight className="h-3 w-3" />
                                              )}
                                              <span>Erledigte To-Dos ({doneTodos.length})</span>
                                            </button>
                                            {popoutShowDone && (
                                              <div className="space-y-1.5 border-t border-slate-200/60 p-1.5">
                                                {doneTodos.map((t) => renderModalTodo(t, true))}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </section>

                                  <section>
                                    <div className="mb-1.5 flex items-center justify-between">
                                      <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                        Anhänge &amp; Links ({occ.attachments.length})
                                      </h4>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPopout(null);
                                          onOpenEventAttachments(occ);
                                        }}
                                        className="text-[10px] font-medium text-blue-600 hover:underline"
                                      >
                                        Verwalten
                                      </button>
                                    </div>

                                    {occ.attachments.length === 0 ? (
                                      <p className="rounded-lg border border-dashed border-slate-200 py-2 text-center text-[11px] text-slate-400">
                                        Keine Anhänge oder Links.
                                      </p>
                                    ) : (
                                      <div className="space-y-1.5">
                                        {occ.attachments.map((att) => {
                                          const sub = att.sub_event_id
                                            ? occ.subEvents.find(
                                                (s) => s.id === att.sub_event_id
                                              )
                                            : null;
                                          const isFocusedAtt =
                                            activePopoutForThis.focusedItemId === att.id;
                                          return (
                                            <button
                                              key={att.id}
                                              type="button"
                                              onClick={() => onOpenAttachment(att)}
                                              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors hover:brightness-95 ${
                                                isFocusedAtt ? 'ring-2 ring-blue-300/80' : ''
                                              }`}
                                              style={{
                                                backgroundColor: theme.lightBg,
                                                borderColor: theme.lightBorder,
                                                color: theme.lightText,
                                              }}
                                            >
                                              <div className="flex min-w-0 items-center gap-1.5">
                                                {att.type === 'link' ? (
                                                  <Link2 className="h-3 w-3 shrink-0 opacity-75" />
                                                ) : (
                                                  <FileText className="h-3 w-3 shrink-0 opacity-75" />
                                                )}
                                                <div className="min-w-0">
                                                  {sub && (
                                                    <div className="text-[10px] opacity-75">
                                                      Untertermin: {sub.title}
                                                    </div>
                                                  )}
                                                  <div className="truncate text-xs font-medium">
                                                    {att.title}
                                                  </div>
                                                </div>
                                              </div>
                                              <ExternalLink className="h-3 w-3 shrink-0 opacity-65" />
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </section>
                                </div>

                                {/* Footer */}
                                <div className="border-t border-slate-200 bg-slate-50 px-3 py-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPopout(null);
                                      onOpenDay(occ.displayDate, occ.occurrenceKey);
                                    }}
                                    className="w-full rounded-lg border border-slate-200 bg-white py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    In Tagesansicht öffnen
                                  </button>
                                </div>
                              </>
                            );
                          })()}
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
                        top: (drag.currentStartMinutes / 60) * hourHeight,
                        height: Math.max(
                          24,
                          (drag.durationMinutes / 60) * hourHeight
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
