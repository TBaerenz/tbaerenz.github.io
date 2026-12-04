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
    dayItems.sort((a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes);

    // Group into connected overlapping clusters
    let cluster: EventOccurrence[] = [];
    let clusterEnd = -1;

    const flushCluster = () => {
      if (cluster.length === 0) return;
      // Assign greedy columns inside cluster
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
        result.push(item);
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
    arr.sort((a, b) => a.sort_order - b.sort_order);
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
        subEvents: subEventsByEvent.get(ev.id) || [],
        todos: evTodos,
        attachments: attachmentsByEvent.get(ev.id) || [],
        overlapIndex: 0,
        overlapCount: 1,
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
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function isTodoCompletedOnDate(
  completions: TodoCompletion[],
  todoId: string,
  dateStr: string
): boolean {
  return completions.some((c) => c.todo_id === todoId && c.completed_date === dateStr);
}
