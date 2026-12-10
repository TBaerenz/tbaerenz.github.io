import type {
  AttachmentItem,
  CalendarEvent,
  Category,
  EventException,
  EventOccurrence,
  RecurrenceRule,
  SubEvent,
  TodoCompletion,
  TodoItem,
  TodoPriority,
  TodoSubtask,
} from '../types/planner';
import {
  addDays,
  getMinutesFromDate,
  getMondayOfWeek,
  parseLocalDate,
  toLocalDateStr,
} from './date';

function daysBetween(startDateStr: string, endDateStr: string): number {
  const a = parseLocalDate(startDateStr);
  const b = parseLocalDate(endDateStr);
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export function matchesRecurrence(
  anchorDateStr: string,
  targetDateStr: string,
  rule: RecurrenceRule | null
): boolean {
  if (!rule) return anchorDateStr === targetDateStr;
  if (targetDateStr < anchorDateStr) return false;
  if (rule.until && targetDateStr > rule.until) return false;

  const interval = Math.max(1, rule.interval || 1);

  if (rule.freq === 'daily') {
    const diff = daysBetween(anchorDateStr, targetDateStr);
    return diff % interval === 0;
  }

  if (rule.freq === 'weekly') {
    const anchorMonday = getMondayOfWeek(anchorDateStr);
    const targetMonday = getMondayOfWeek(targetDateStr);
    const weeksDiff = Math.round(daysBetween(anchorMonday, targetMonday) / 7);
    if (weeksDiff < 0 || weeksDiff % interval !== 0) return false;

    const targetWeekday = parseLocalDate(targetDateStr).getDay();
    const weekdays =
      rule.weekdays && rule.weekdays.length > 0
        ? rule.weekdays
        : [parseLocalDate(anchorDateStr).getDay()];
    return weekdays.includes(targetWeekday);
  }

  if (rule.freq === 'monthly') {
    const anchor = parseLocalDate(anchorDateStr);
    const target = parseLocalDate(targetDateStr);
    const monthsDiff =
      (target.getFullYear() - anchor.getFullYear()) * 12 +
      (target.getMonth() - anchor.getMonth());
    if (monthsDiff < 0 || monthsDiff % interval !== 0) return false;

    // Handle months with fewer days (e.g. 31st -> last day of month)
    const lastDayOfTargetMonth = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    const expectedDay = Math.min(anchor.getDate(), lastDayOfTargetMonth);
    return target.getDate() === expectedDay;
  }

  return false;
}

export function formatRecurrenceSummary(rule: RecurrenceRule | null): string {
  if (!rule) return 'Keine Wiederholung';
  const interval = Math.max(1, rule.interval || 1);
  const weekdayNames: Record<number, string> = {
    1: 'Mo',
    2: 'Di',
    3: 'Mi',
    4: 'Do',
    5: 'Fr',
    6: 'Sa',
    0: 'So',
  };

  let base = '';
  if (rule.freq === 'daily') {
    base = interval === 1 ? 'Täglich' : `Alle ${interval} Tage`;
  } else if (rule.freq === 'weekly') {
    const days = (rule.weekdays || [])
      .slice()
      .sort((a, b) => ((a === 0 ? 7 : a) - (b === 0 ? 7 : b)))
      .map((d) => weekdayNames[d])
      .join(', ');
    const prefix = interval === 1 ? 'Wöchentlich' : `Alle ${interval} Wochen`;
    base = days ? `${prefix} (${days})` : prefix;
  } else {
    base = interval === 1 ? 'Monatlich' : `Alle ${interval} Monate`;
  }

  if (rule.until) {
    return `${base} · bis ${rule.until.split('-').reverse().join('.')}`;
  }
  return base;
}

export function assignOverlapLayout(occurrences: EventOccurrence[]): EventOccurrence[] {
  const byDay = new Map<string, EventOccurrence[]>();
  for (const occ of occurrences) {
    const list = byDay.get(occ.displayDate) || [];
    list.push(occ);
    byDay.set(occ.displayDate, list);
  }

  const result: EventOccurrence[] = [];

  for (const [, dayItems] of byDay) {
    dayItems.sort(
      (a, b) =>
        a.startMinutes - b.startMinutes ||
        b.endMinutes - b.startMinutes - (a.endMinutes - a.startMinutes)
    );

    // Group into connected overlapping clusters
    let cluster: EventOccurrence[] = [];
    let clusterEnd = -1;

    const flushCluster = () => {
      if (cluster.length === 0) return;

      const longItems = cluster.filter((it) => it.endMinutes - it.startMinutes > 30);
      const shortItems = cluster.filter((it) => it.endMinutes - it.startMinutes <= 30);

      // Special rule: when short (15-30 min) events overlap with a long event,
      // the long event keeps 100% width in the background and short events overlay cleanly on the right!
      if (longItems.length > 0 && shortItems.length > 0) {
        const longColEnds: number[] = [];
        for (const item of longItems) {
          let placedCol = longColEnds.findIndex((endMin) => endMin <= item.startMinutes);
          if (placedCol === -1) {
            placedCol = longColEnds.length;
            longColEnds.push(item.endMinutes);
          } else {
            longColEnds[placedCol] = item.endMinutes;
          }
          item.overlapIndex = placedCol;
        }
        const totalLongCols = Math.max(1, longColEnds.length);
        for (const item of longItems) {
          item.overlapCount = totalLongCols;
          if (totalLongCols === 1) {
            item.layoutLeftPct = 0;
            item.layoutWidthPct = 100;
            item.layoutZOffset = 0;
          } else {
            item.layoutWidthPct = 70;
            item.layoutLeftPct = item.overlapIndex * (30 / (totalLongCols - 1));
            item.layoutZOffset = item.overlapIndex;
          }
          result.push(item);
        }

        const shortColEnds: number[] = [];
        for (const item of shortItems) {
          let placedCol = shortColEnds.findIndex((endMin) => endMin <= item.startMinutes);
          if (placedCol === -1) {
            placedCol = shortColEnds.length;
            shortColEnds.push(item.endMinutes);
          } else {
            shortColEnds[placedCol] = item.endMinutes;
          }
          item.overlapIndex = placedCol;
        }
        const totalShortCols = Math.max(1, shortColEnds.length);
        for (const item of shortItems) {
          item.overlapCount = totalLongCols + totalShortCols;
          if (totalShortCols === 1) {
            item.layoutLeftPct = 28;
            item.layoutWidthPct = 72;
          } else {
            item.layoutWidthPct = 52;
            item.layoutLeftPct = 28 + item.overlapIndex * (20 / (totalShortCols - 1));
          }
          item.layoutZOffset = totalLongCols + 2 + item.overlapIndex;
          result.push(item);
        }
      } else {
        const colEnds: number[] = [];
        for (const item of cluster) {
          let placedCol = colEnds.findIndex((endMin) => endMin <= item.startMinutes);
          if (placedCol === -1) {
            placedCol = colEnds.length;
            colEnds.push(item.endMinutes);
          } else {
            colEnds[placedCol] = item.endMinutes;
          }
          item.overlapIndex = placedCol;
        }
        const totalCols = Math.max(1, colEnds.length);
        for (const item of cluster) {
          item.overlapCount = totalCols;
          item.layoutWidthPct = totalCols > 1 ? 70 : 100;
          item.layoutLeftPct =
            totalCols > 1 ? item.overlapIndex * (30 / (totalCols - 1)) : 0;
          item.layoutZOffset = item.overlapIndex;
          result.push(item);
        }
      }

      cluster = [];
      clusterEnd = -1;
    };

    for (const item of dayItems) {
      if (cluster.length === 0 || item.startMinutes < clusterEnd) {
        cluster.push(item);
        clusterEnd = Math.max(clusterEnd, item.endMinutes);
      } else {
        flushCluster();
        cluster.push(item);
        clusterEnd = item.endMinutes;
      }
    }
    flushCluster();

    // Compute foreground lightness depth for overlapping events that share the exact same color
    const sortedByZ = [...dayItems].sort((a, b) => a.layoutZOffset - b.layoutZOffset);
    for (const item of sortedByZ) {
      const itemColor = item.colorHex.trim().toUpperCase();
      let maxBehindDepth = -1;
      for (const other of sortedByZ) {
        if (other.layoutZOffset >= item.layoutZOffset) break;
        if (
          other.startMinutes < item.endMinutes &&
          item.startMinutes < other.endMinutes &&
          other.colorHex.trim().toUpperCase() === itemColor
        ) {
          maxBehindDepth = Math.max(maxBehindDepth, other.sameColorOverlapDepth);
        }
      }
      item.sameColorOverlapDepth = maxBehindDepth + 1;
    }
  }

  return result;
}

export function expandEventsForDates(
  events: CalendarEvent[],
  exceptions: EventException[],
  categories: Category[],
  subEvents: SubEvent[],
  todos: TodoItem[],
  attachments: AttachmentItem[],
  dateList: string[]
): EventOccurrence[] {
  if (dateList.length === 0) return [];

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const exceptionMap = new Map<string, EventException>();
  for (const ex of exceptions) {
    exceptionMap.set(`${ex.event_id}::${ex.occurrence_date}`, ex);
  }

  const subEventsByEvent = new Map<string, SubEvent[]>();
  for (const se of subEvents) {
    const arr = subEventsByEvent.get(se.event_id) || [];
    arr.push(se);
    subEventsByEvent.set(se.event_id, arr);
  }
  for (const [, arr] of subEventsByEvent) {
    arr.sort((a, b) => a.sort_order - b.sort_order);
  }

  const todosByEvent = new Map<string, TodoItem[]>();
  for (const td of todos) {
    if (!td.event_id) continue;
    const arr = todosByEvent.get(td.event_id) || [];
    arr.push(td);
    todosByEvent.set(td.event_id, arr);
  }
  for (const [, arr] of todosByEvent) {
    arr.sort(compareTodosByPriority);
  }

  const attachmentsByEvent = new Map<string, AttachmentItem[]>();
  for (const att of attachments) {
    const arr = attachmentsByEvent.get(att.event_id) || [];
    arr.push(att);
    attachmentsByEvent.set(att.event_id, arr);
  }
  for (const [, arr] of attachmentsByEvent) {
    arr.sort((a, b) => a.sort_order - b.sort_order);
  }

  const dateSet = new Set(dateList);
  // Check +/- 3 days around dateList so exceptions moving an occurrence into the visible window are still caught
  const expandedCheckDates = new Set(dateList);
  for (const d of dateList) {
    expandedCheckDates.add(addDays(d, -1));
    expandedCheckDates.add(addDays(d, 1));
  }
  // Also include original occurrence dates of any exceptions whose override lands inside dateList
  for (const ex of exceptions) {
    if (!ex.is_deleted && ex.override_start_at) {
      const overrideDate = toLocalDateStr(new Date(ex.override_start_at));
      if (dateSet.has(overrideDate)) {
        expandedCheckDates.add(ex.occurrence_date);
      }
    }
  }

  const rawOccurrences: EventOccurrence[] = [];
  const seenKeys = new Set<string>();

  for (const ev of events) {
    const masterStart = new Date(ev.start_at);
    const masterEnd = new Date(ev.end_at);
    const anchorDateStr = toLocalDateStr(masterStart);
    const durationMs = Math.max(15 * 60 * 1000, masterEnd.getTime() - masterStart.getTime());

    const cat = ev.category_id ? categoryMap.get(ev.category_id) : undefined;
    const colorHex = ev.custom_color || cat?.color || '#2563EB';
    const categoryName = cat?.name || null;

    for (const candidateDate of expandedCheckDates) {
      if (!matchesRecurrence(anchorDateStr, candidateDate, ev.recurrence_rule)) continue;

      const key = `${ev.id}::${candidateDate}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const ex = exceptionMap.get(key);
      if (ex?.is_deleted) continue;

      let startAt: Date;
      let endAt: Date;

      if (ex?.override_start_at && ex?.override_end_at) {
        startAt = new Date(ex.override_start_at);
        endAt = new Date(ex.override_end_at);
      } else {
        const occBase = parseLocalDate(candidateDate);
        startAt = new Date(
          occBase.getFullYear(),
          occBase.getMonth(),
          occBase.getDate(),
          masterStart.getHours(),
          masterStart.getMinutes(),
          0,
          0
        );
        endAt = new Date(startAt.getTime() + durationMs);
      }

      const displayDate = toLocalDateStr(startAt);
      if (!dateSet.has(displayDate)) continue;

      const startMinutes = getMinutesFromDate(startAt);
      const rawEndMinutes =
        toLocalDateStr(endAt) === displayDate ? getMinutesFromDate(endAt) : 24 * 60;
      const endMinutes = Math.max(startMinutes + 15, rawEndMinutes);

      const evTodos = (todosByEvent.get(ev.id) || []).filter((t) => {
        if (!ev.recurrence_rule) return true;
        if (!t.due_date) return true;
        return t.due_date === candidateDate || t.due_date === displayDate;
      });

      const isCancelled =
        ex && typeof ex.is_cancelled === 'boolean'
          ? ex.is_cancelled
          : Boolean(ev.is_cancelled);

      rawOccurrences.push({
        occurrenceKey: key,
        event: ev,
        originalDate: candidateDate,
        displayDate,
        title: ex?.override_title || ev.title,
        startAt,
        endAt,
        startMinutes,
        endMinutes,
        colorHex,
        categoryName,
        isRecurring: Boolean(ev.recurrence_rule),
        hasException: Boolean(ex),
        isCancelled,
        subEvents: subEventsByEvent.get(ev.id) || [],
        todos: evTodos,
        attachments: attachmentsByEvent.get(ev.id) || [],
        overlapIndex: 0,
        overlapCount: 1,
        layoutLeftPct: 0,
        layoutWidthPct: 100,
        layoutZOffset: 0,
        sameColorOverlapDepth: 0,
      });
    }
  }

  return assignOverlapLayout(rawOccurrences);
}

export function getLooseTodosForDate(todos: TodoItem[], dateStr: string): TodoItem[] {
  return todos
    .filter((t) => {
      if (t.event_id !== null) return false;
      if (!t.due_date) return false;
      return matchesRecurrence(t.due_date, dateStr, t.recurrence_rule);
    })
    .sort(compareTodosByPriority);
}

export function isTodoCompletedOnDate(
  completions: TodoCompletion[],
  todoId: string,
  dateStr: string
): boolean {
  return completions.some((c) => c.todo_id === todoId && c.completed_date === dateStr);
}

export function isSubtaskCompletedOnDate(
  subtask: TodoSubtask,
  dateStr: string,
  isRecurringContext: boolean
): boolean {
  if (isRecurringContext) {
    return Boolean(subtask.completed_dates?.includes(dateStr));
  }
  return Boolean(subtask.completed || subtask.completed_dates?.includes(dateStr));
}

export function normalizeTodoPriority(priority: TodoPriority | number | undefined): TodoPriority {
  if (priority === 3) return 3;
  if (priority === 2) return 2;
  return 1;
}

export function nextTodoPriority(priority: TodoPriority | number | undefined): TodoPriority {
  const cur = normalizeTodoPriority(priority);
  if (cur === 1) return 2;
  if (cur === 2) return 3;
  return 1;
}

export function compareTodosByPriority(
  a: {priority?: TodoPriority; sort_order?: number},
  b: {priority?: TodoPriority; sort_order?: number}
): number {
  const pDiff = normalizeTodoPriority(b.priority) - normalizeTodoPriority(a.priority);
  if (pDiff !== 0) return pDiff;
  return (a.sort_order ?? 0) - (b.sort_order ?? 0);
}

export function computeDropReorderWithPriority<
  T extends {id: string; priority?: TodoPriority},
>(
  sortedItems: T[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after'
): {
  orderedIds: string[];
  newPriority: TodoPriority;
  priorityUpdates: Record<string, TodoPriority>;
} | null {
  if (draggedId === targetId) return null;
  const draggedItem = sortedItems.find((it) => it.id === draggedId);
  if (!draggedItem) return null;

  const remaining = sortedItems.filter((it) => it.id !== draggedId);
  const targetIdx = remaining.findIndex((it) => it.id === targetId);
  if (targetIdx === -1) return null;

  const insertIndex = position === 'before' ? targetIdx : targetIdx + 1;
  const aboveItem = insertIndex > 0 ? remaining[insertIndex - 1] : null;
  const belowItem = insertIndex < remaining.length ? remaining[insertIndex] : null;

  const oldPriority = normalizeTodoPriority(draggedItem.priority);
  let newPriority: TodoPriority;
  if (aboveItem) {
    newPriority = normalizeTodoPriority(aboveItem.priority);
  } else if (belowItem) {
    newPriority = Math.max(oldPriority, normalizeTodoPriority(belowItem.priority)) as TodoPriority;
  } else {
    newPriority = oldPriority;
  }

  const next = [...remaining];
  next.splice(insertIndex, 0, draggedItem);

  const priorityUpdates: Record<string, TodoPriority> = {};
  if (newPriority !== oldPriority) {
    priorityUpdates[draggedId] = newPriority;
  }

  return {
    orderedIds: next.map((it) => it.id),
    newPriority,
    priorityUpdates,
  };
}

export function computeArrowMoveWithPriority<
  T extends {id: string; priority?: TodoPriority},
>(
  sortedItems: T[],
  itemId: string,
  delta: -1 | 1
): {
  orderedIds: string[];
  newPriority: TodoPriority;
  priorityUpdates: Record<string, TodoPriority>;
} | null {
  const idx = sortedItems.findIndex((it) => it.id === itemId);
  const targetIdx = idx + delta;
  if (idx === -1 || targetIdx < 0 || targetIdx >= sortedItems.length) return null;

  const movedItem = sortedItems[idx];
  const neighbor = sortedItems[targetIdx];
  const oldPriority = normalizeTodoPriority(movedItem.priority);
  const newPriority = normalizeTodoPriority(neighbor.priority);

  const next = [...sortedItems];
  const [removed] = next.splice(idx, 1);
  next.splice(targetIdx, 0, removed);

  const priorityUpdates: Record<string, TodoPriority> = {};
  if (newPriority !== oldPriority) {
    priorityUpdates[itemId] = newPriority;
  }

  return {
    orderedIds: next.map((it) => it.id),
    newPriority,
    priorityUpdates,
  };
}

export function getPriorityMeta(priority: TodoPriority | number | undefined): {
  label: string;
  shortLabel: string;
  className: string;
} {
  switch (normalizeTodoPriority(priority)) {
    case 3:
      return {
        label: 'Hoch',
        shortLabel: 'Hoch',
        className: 'text-red-700 bg-red-50 border-red-200',
      };
    case 2:
      return {
        label: 'Mittel',
        shortLabel: 'Mittel',
        className: 'text-amber-700 bg-amber-50 border-amber-200',
      };
    default:
      return {
        label: 'Niedrig',
        shortLabel: 'Niedrig',
        className: 'text-sky-700 bg-sky-50 border-sky-200',
      };
  }
}

export function computeTabPacking(
  cardHeightPx: number,
  totalCount: number,
  baseTabHeight: number,
  defaultOverlap = 3
): {
  tabHeight: number;
  marginTopPx: number;
  isTight: boolean;
  isUltraTight: boolean;
  topOffsetPx: number;
} {
  if (totalCount <= 0) {
    return {
      tabHeight: baseTabHeight,
      marginTopPx: 0,
      isTight: false,
      isUltraTight: false,
      topOffsetPx: 2,
    };
  }

  const topOffsetPx = cardHeightPx < 36 ? 1 : 4;
  const availH = Math.max(18, cardHeightPx - topOffsetPx * 2);
  const defaultStep = baseTabHeight - defaultOverlap;
  const defaultTotalH = baseTabHeight + Math.max(0, totalCount - 1) * defaultStep;

  if (defaultTotalH <= availH) {
    return {
      tabHeight: baseTabHeight,
      marginTopPx: -defaultOverlap,
      isTight: false,
      isUltraTight: false,
      topOffsetPx,
    };
  }

  if (totalCount === 1) {
    return {
      tabHeight: Math.max(12, Math.min(baseTabHeight, availH)),
      marginTopPx: 0,
      isTight: true,
      isUltraTight: false,
      topOffsetPx,
    };
  }

  const minTabH = 7;
  const idealTabH = Math.floor((availH + (totalCount - 1) * 2) / totalCount);
  const tabHeight = Math.max(minTabH, Math.min(baseTabHeight, idealTabH));
  const step = (availH - tabHeight) / (totalCount - 1);
  const marginTopPx = Math.min(-1, step - tabHeight);

  return {
    tabHeight,
    marginTopPx,
    isTight: true,
    isUltraTight: step < 8,
    topOffsetPx,
  };
}

