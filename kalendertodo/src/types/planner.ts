export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly';

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number;
  /** JS getDay() convention: 0 = Sun, 1 = Mon, ..., 6 = Sat */
  weekdays?: number[];
  /** Optional inclusive YYYY-MM-DD end date */
  until?: string | null;
}

export type TodoPriority = 0 | 1 | 2 | 3; // Legacy 0 treated as 1 (Niedrig), 1 = Niedrig, 2 = Mittel, 3 = Hoch

export interface TodoSubtask {
  id: string;
  title: string;
  completed?: boolean;
  completed_dates?: string[];
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  color: string;
  sort_order: number;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  user_id: string;
  category_id: string | null;
  title: string;
  custom_color: string | null;
  start_at: string;
  end_at: string;
  recurrence_rule: RecurrenceRule | null;
  is_cancelled?: boolean;
  created_at: string;
}

export interface EventException {
  id: string;
  user_id: string;
  event_id: string;
  occurrence_date: string; // YYYY-MM-DD of original occurrence
  is_deleted: boolean;
  is_cancelled?: boolean | null;
  override_title: string | null;
  override_start_at: string | null;
  override_end_at: string | null;
}

export interface SubEvent {
  id: string;
  user_id: string;
  event_id: string;
  title: string;
  start_time: string | null; // HH:MM
  end_time: string | null; // HH:MM
  sort_order: number;
}

export interface TodoItem {
  id: string;
  user_id: string;
  event_id: string | null;
  sub_event_id: string | null;
  due_date: string | null; // YYYY-MM-DD
  title: string;
  sort_order: number;
  priority: TodoPriority;
  is_starred?: boolean;
  is_birthday?: boolean;
  subtasks: TodoSubtask[];
  recurrence_rule: RecurrenceRule | null;
  created_at: string;
}

export interface TodoCompletion {
  id: string;
  user_id: string;
  todo_id: string;
  completed_date: string; // YYYY-MM-DD
  completed_at: string;
}

export interface AttachmentItem {
  id: string;
  user_id: string;
  event_id: string;
  sub_event_id: string | null;
  type: 'link' | 'file';
  title: string;
  url: string | null;
  storage_path: string | null;
  mime_type: string | null;
  file_size: number | null;
  sort_order: number;
  created_at: string;
}

export interface CustomList {
  id: string;
  user_id: string;
  title: string;
  color: string;
  sort_order: number;
  created_at: string;
}

export interface CustomListItem {
  id: string;
  user_id: string;
  list_id: string;
  title: string;
  is_done: boolean;
  priority: TodoPriority;
  subtasks: TodoSubtask[];
  sort_order: number;
  created_at: string;
}

export interface EventOccurrence {
  occurrenceKey: string; // `${event.id}::${originalDate}`
  event: CalendarEvent;
  originalDate: string; // YYYY-MM-DD
  displayDate: string; // YYYY-MM-DD (can differ if single occurrence was moved)
  title: string;
  startAt: Date;
  endAt: Date;
  startMinutes: number;
  endMinutes: number;
  colorHex: string;
  categoryName: string | null;
  isRecurring: boolean;
  hasException: boolean;
  isCancelled: boolean;
  subEvents: SubEvent[];
  todos: TodoItem[];
  attachments: AttachmentItem[];
  overlapIndex: number;
  overlapCount: number;
  layoutLeftPct: number;
  layoutWidthPct: number;
  layoutZOffset: number;
  sameColorOverlapDepth: number;
}

export type ViewMode = 'week' | 'day' | 'list' | 'lists' | 'settings';

export interface PlannerDataState {
  categories: Category[];
  events: CalendarEvent[];
  exceptions: EventException[];
  subEvents: SubEvent[];
  todos: TodoItem[];
  completions: TodoCompletion[];
  attachments: AttachmentItem[];
  customLists: CustomList[];
  customListItems: CustomListItem[];
}
