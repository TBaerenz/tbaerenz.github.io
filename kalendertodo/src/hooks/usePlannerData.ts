import {useCallback, useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ALLOWED_EMAIL, isSupabaseConfigured, supabase} from '../lib/supabase';
import type {
  AttachmentItem,
  CalendarEvent,
  Category,
  CustomList,
  CustomListItem,
  EventException,
  PlannerDataState,
  RecurrenceRule,
  SubEvent,
  TodoCompletion,
  TodoItem,
  TodoPriority,
  TodoSubtask,
} from '../types/planner';
import {sanitizeExternalUrl, toOpenableLinkHref} from '../utils/color';
import {toLocalDateStr} from '../utils/date';

const EMPTY_DATA: PlannerDataState = {
  categories: [],
  events: [],
  exceptions: [],
  subEvents: [],
  todos: [],
  completions: [],
  attachments: [],
  customLists: [],
  customListItems: [],
};

const CUSTOM_LISTS_FALLBACK_KEY = 'kalendertodo-custom-lists-v1';
const TODO_EXTRAS_FALLBACK_KEY = 'kalendertodo-todo-extras-v1';
const CANCELLED_EVENTS_FALLBACK_KEY = 'kalendertodo-cancelled-events-v1';
const DARK_MODE_CACHE_KEY = 'kalendertodo-dark-mode-v1';

function readCachedDarkMode(): boolean {
  try {
    return localStorage.getItem(DARK_MODE_CACHE_KEY) === '1';
  } catch {
    return false;
  }
}

function applyDarkModeClass(enabled: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', enabled);
  document.documentElement.style.colorScheme = enabled ? 'dark' : 'light';
}

interface CancelledEventsFallback {
  events: Record<string, boolean>;
  exceptions: Record<string, boolean>; // `${eventId}::${occurrenceDate}` -> cancelled
}

function readCancelledEventsFallback(): CancelledEventsFallback {
  try {
    const raw = localStorage.getItem(CANCELLED_EVENTS_FALLBACK_KEY);
    if (!raw) return {events: {}, exceptions: {}};
    const parsed = JSON.parse(raw);
    return {
      events: parsed?.events && typeof parsed.events === 'object' ? parsed.events : {},
      exceptions:
        parsed?.exceptions && typeof parsed.exceptions === 'object' ? parsed.exceptions : {},
    };
  } catch {
    return {events: {}, exceptions: {}};
  }
}

function writeCancelledEventsFallback(next: CancelledEventsFallback) {
  try {
    localStorage.setItem(CANCELLED_EVENTS_FALLBACK_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

interface TodoExtraFallback {
  priority?: TodoPriority;
  is_starred?: boolean;
  is_birthday?: boolean;
  subtasks?: TodoSubtask[];
}

function readTodoExtrasFallback(): Record<string, TodoExtraFallback> {
  try {
    const raw = localStorage.getItem(TODO_EXTRAS_FALLBACK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTodoExtrasFallback(todoId: string, extra: TodoExtraFallback) {
  try {
    const current = readTodoExtrasFallback();
    const cleaned: TodoExtraFallback = {};
    if (typeof extra.priority === 'number') cleaned.priority = extra.priority;
    if (typeof extra.is_starred === 'boolean') cleaned.is_starred = extra.is_starred;
    if (typeof extra.is_birthday === 'boolean') cleaned.is_birthday = extra.is_birthday;
    if (Array.isArray(extra.subtasks)) cleaned.subtasks = extra.subtasks;
    current[todoId] = {
      ...current[todoId],
      ...cleaned,
    };
    localStorage.setItem(TODO_EXTRAS_FALLBACK_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

function readCustomListsFallback(): {lists: CustomList[]; items: CustomListItem[]} {
  try {
    const raw = localStorage.getItem(CUSTOM_LISTS_FALLBACK_KEY);
    if (!raw) return {lists: [], items: []};
    const parsed = JSON.parse(raw);
    return {
      lists: Array.isArray(parsed?.lists) ? parsed.lists : [],
      items: Array.isArray(parsed?.items) ? parsed.items : [],
    };
  } catch {
    return {lists: [], items: []};
  }
}

function writeCustomListsFallback(lists: CustomList[], items: CustomListItem[]) {
  try {
    localStorage.setItem(CUSTOM_LISTS_FALLBACK_KEY, JSON.stringify({lists, items}));
  } catch {
    // Ignore storage errors
  }
}

function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as {code?: unknown}).code || '') : '';
  const message =
    'message' in err ? String((err as {message?: unknown}).message || '').toLowerCase() : '';
  if (['42703', '42P01', 'PGRST204', 'PGRST205'].includes(code)) return true;
  return (
    message.includes('does not exist') ||
    message.includes('schema cache') ||
    message.includes('custom_lists') ||
    message.includes('custom_list_items') ||
    message.includes('user_settings') ||
    (message.includes('column') &&
      (message.includes('priority') ||
        message.includes('subtasks') ||
        message.includes('is_starred') ||
        message.includes('is_birthday') ||
        message.includes('dark_mode') ||
        message.includes('is_cancelled')))
  );
}

function normalizeTodoRow(row: Record<string, unknown>, extras: Record<string, TodoExtraFallback>): TodoItem {
  const id = String(row.id);
  const extra = extras[id];
  const rawPriority =
    typeof row.priority === 'number'
      ? row.priority
      : typeof extra?.priority === 'number'
        ? extra.priority
        : 1;
  const clampedPriority = (rawPriority === 3 ? 3 : rawPriority === 2 ? 2 : 1) as TodoPriority;

  const isStarred =
    typeof row.is_starred === 'boolean' ? row.is_starred : Boolean(extra?.is_starred);
  const isBirthday =
    typeof row.is_birthday === 'boolean' ? row.is_birthday : Boolean(extra?.is_birthday);

  const rawSubtasks = Array.isArray(row.subtasks)
    ? (row.subtasks as TodoSubtask[])
    : Array.isArray(extra?.subtasks)
      ? extra.subtasks
      : [];

  return {
    id,
    user_id: String(row.user_id || ''),
    event_id: row.event_id ? String(row.event_id) : null,
    sub_event_id: row.sub_event_id ? String(row.sub_event_id) : null,
    due_date: row.due_date ? String(row.due_date) : null,
    title: String(row.title || ''),
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    priority: clampedPriority,
    is_starred: isStarred,
    is_birthday: isBirthday,
    subtasks: rawSubtasks.map((s) => ({
      id: String(s.id || crypto.randomUUID()),
      title: String(s.title || ''),
      completed: Boolean(s.completed),
      completed_dates: Array.isArray(s.completed_dates) ? s.completed_dates : [],
    })),
    recurrence_rule: (row.recurrence_rule as RecurrenceRule | null) || null,
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

function normalizeCustomListItemRow(row: Record<string, unknown>): CustomListItem {
  const rawPriority = typeof row.priority === 'number' ? row.priority : 1;
  const clampedPriority = (rawPriority === 3 ? 3 : rawPriority === 2 ? 2 : 1) as TodoPriority;
  const rawSubtasks = Array.isArray(row.subtasks) ? (row.subtasks as TodoSubtask[]) : [];
  return {
    id: String(row.id),
    user_id: String(row.user_id || ''),
    list_id: String(row.list_id || ''),
    title: String(row.title || ''),
    is_done: Boolean(row.is_done),
    priority: clampedPriority,
    subtasks: rawSubtasks.map((s) => ({
      id: String(s.id || crypto.randomUUID()),
      title: String(s.title || ''),
      completed: Boolean(s.completed),
      completed_dates: Array.isArray(s.completed_dates) ? s.completed_dates : [],
    })),
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

export interface SubEventDraft {
  id?: string;
  tempKey: string;
  title: string;
  start_time: string;
  end_time: string;
}

export interface EventTodoDraft {
  id?: string;
  title: string;
  subEventKey: string | null; // matches SubEventDraft.tempKey or sub_event id
  due_date?: string | null;
  priority: TodoPriority;
  is_starred?: boolean;
  is_birthday?: boolean;
  subtasks: TodoSubtask[];
  recurrence_rule: RecurrenceRule | null;
}

export interface EventAttachmentDraft {
  id?: string;
  type: 'link' | 'file';
  title: string;
  url: string | null;
  storage_path: string | null;
  mime_type: string | null;
  file_size: number | null;
  pendingFile?: File;
  subEventKey: string | null;
}

export interface SaveEventPayload {
  eventId?: string;
  occurrenceDate?: string;
  scope?: 'single' | 'series';
  title: string;
  category_id: string | null;
  custom_color: string | null;
  start_at: string;
  end_at: string;
  recurrence_rule: RecurrenceRule | null;
  subEvents: SubEventDraft[];
  todos: EventTodoDraft[];
  attachments: EventAttachmentDraft[];
}

export function usePlannerData() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [schemaNeedsMigration, setSchemaNeedsMigration] = useState<boolean>(false);
  const [data, setData] = useState<PlannerDataState>(EMPTY_DATA);
  const [darkMode, setDarkModeState] = useState<boolean>(() => {
    const initial = readCachedDarkMode();
    applyDarkModeClass(initial);
    return initial;
  });

  useEffect(() => {
    applyDarkModeClass(darkMode);
    try {
      localStorage.setItem(DARK_MODE_CACHE_KEY, darkMode ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  const isEmailAllowed = useCallback((candidateUser: User | null): {allowed: boolean; email: string} => {
    if (!candidateUser) return {allowed: false, email: ''};
    const normalizeEmail = (email: string) =>
      email.trim().toLowerCase().replace(/@googlemail\.com$/, '@gmail.com');
    const userEmail = (candidateUser.email || '').trim().toLowerCase();
    const allowedList = ALLOWED_EMAIL.split(',')
      .map((s) => normalizeEmail(s))
      .filter(Boolean);
    if (allowedList.length > 0 && !allowedList.includes(normalizeEmail(userEmail))) {
      return {allowed: false, email: userEmail};
    }
    return {allowed: true, email: userEmail};
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let active = true;
    let settledByListener = false;

    const applySessionUser = (candidate: User | null) => {
      if (!active) return;
      if (!candidate) {
        setUser(null);
        setAuthLoading(false);
        return;
      }
      const check = isEmailAllowed(candidate);
      if (!check.allowed) {
        setUser(null);
        setAuthError(
          `Zugriff während der Testphase auf ${ALLOWED_EMAIL} beschränkt (angemeldet als ${check.email || 'unbekannt'}).`
        );
        setAuthLoading(false);
        setTimeout(() => {
          void supabase?.auth.signOut();
        }, 0);
        return;
      }
      setAuthError(null);
      setUser(candidate);
      setAuthLoading(false);
    };

    const {data: sub} = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        settledByListener = true;
        applySessionUser(null);
        return;
      }
      if (session?.user) {
        settledByListener = true;
        applySessionUser(session.user);
      } else if (event === 'INITIAL_SESSION') {
        // Wait for getSession()
      }
    });

    supabase.auth.getSession().then(({data: sessionData, error}) => {
      if (!active) return;
      if (error) {
        setAuthError(error.message);
        setAuthLoading(false);
        return;
      }
      if (sessionData.session?.user) {
        applySessionUser(sessionData.session.user);
      } else if (!settledByListener) {
        applySessionUser(null);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [isEmailAllowed]);

  const refreshAll = useCallback(async (opts?: {silent?: boolean}) => {
    if (!supabase || !user) return;
    if (!opts?.silent) setDataLoading(true);
    setDataError(null);

    try {
      const [catRes, evRes, exRes, subRes, todoRes, compRes, attRes] = await Promise.all([
        supabase.from('categories').select('*').order('sort_order', {ascending: true}),
        supabase.from('events').select('*').order('start_at', {ascending: true}),
        supabase.from('event_exceptions').select('*'),
        supabase.from('sub_events').select('*').order('sort_order', {ascending: true}),
        supabase.from('todos').select('*').order('sort_order', {ascending: true}),
        supabase.from('todo_completions').select('*'),
        supabase.from('attachments').select('*').order('sort_order', {ascending: true}),
      ]);

      const firstError =
        catRes.error ||
        evRes.error ||
        exRes.error ||
        subRes.error ||
        todoRes.error ||
        compRes.error ||
        attRes.error;

      if (firstError) {
        throw firstError;
      }

      const extras = readTodoExtrasFallback();
      const todoRows = (todoRes.data || []) as Array<Record<string, unknown>>;
      const missingTodoColumns =
        todoRows.length > 0 &&
        (typeof todoRows[0].priority === 'undefined' ||
          !('is_starred' in todoRows[0]) ||
          !('is_birthday' in todoRows[0]) ||
          !('subtasks' in todoRows[0]));

      // Load custom lists safely in separate try/catch so missing tables never break calendar
      let customLists: CustomList[] = [];
      let customListItems: CustomListItem[] = [];
      let missingListsTables = false;

      try {
        const [listsRes, itemsRes] = await Promise.all([
          supabase.from('custom_lists').select('*').order('sort_order', {ascending: true}),
          supabase.from('custom_list_items').select('*').order('sort_order', {ascending: true}),
        ]);
        if (listsRes.error || itemsRes.error) {
          const err = listsRes.error || itemsRes.error;
          if (isMissingSchemaError(err)) {
            missingListsTables = true;
            const fb = readCustomListsFallback();
            customLists = fb.lists;
            customListItems = fb.items;
          }
        } else {
          customLists = (listsRes.data || []) as CustomList[];
          customListItems = ((itemsRes.data || []) as Array<Record<string, unknown>>).map(
            normalizeCustomListItemRow
          );
        }
      } catch {
        missingListsTables = true;
        const fb = readCustomListsFallback();
        customLists = fb.lists;
        customListItems = fb.items;
      }

      let missingSettingsTable = false;
      try {
        const settingsRes = await supabase
          .from('user_settings')
          .select('dark_mode')
          .maybeSingle();
        if (settingsRes.error) {
          if (isMissingSchemaError(settingsRes.error)) {
            missingSettingsTable = true;
          }
        } else if (
          settingsRes.data &&
          typeof settingsRes.data.dark_mode === 'boolean'
        ) {
          setDarkModeState(settingsRes.data.dark_mode);
        }
      } catch {
        missingSettingsTable = true;
      }

      if (missingListsTables || missingTodoColumns || missingSettingsTable) {
        setSchemaNeedsMigration(true);
      }

      const cancelledFb = readCancelledEventsFallback();
      const rawEvents = (evRes.data || []) as Array<CalendarEvent & Record<string, unknown>>;
      const normalizedEvents: CalendarEvent[] = rawEvents.map((ev) => ({
        ...ev,
        is_cancelled:
          typeof ev.is_cancelled === 'boolean'
            ? ev.is_cancelled
            : Boolean(cancelledFb.events[ev.id]),
      }));

      const rawExceptions = (exRes.data || []) as Array<EventException & Record<string, unknown>>;
      const normalizedExceptions: EventException[] = rawExceptions.map((ex) => {
        const fbKey = `${ex.event_id}::${ex.occurrence_date}`;
        const hasFb = Object.prototype.hasOwnProperty.call(cancelledFb.exceptions, fbKey);
        return {
          ...ex,
          is_cancelled:
            typeof ex.is_cancelled === 'boolean' || ex.is_cancelled === null
              ? ex.is_cancelled
              : hasFb
                ? cancelledFb.exceptions[fbKey]
                : null,
        };
      });

      // Merge virtual fallback exception entries when occurrence has no DB exception row yet
      const existingExKeys = new Set(
        normalizedExceptions.map((ex) => `${ex.event_id}::${ex.occurrence_date}`)
      );
      for (const [fbKey, fbCancelled] of Object.entries(cancelledFb.exceptions)) {
        if (!existingExKeys.has(fbKey)) {
          const sepIdx = fbKey.indexOf('::');
          if (sepIdx !== -1) {
            normalizedExceptions.push({
              id: `local-cancel-${fbKey}`,
              user_id: user.id,
              event_id: fbKey.slice(0, sepIdx),
              occurrence_date: fbKey.slice(sepIdx + 2),
              is_deleted: false,
              is_cancelled: fbCancelled,
              override_title: null,
              override_start_at: null,
              override_end_at: null,
            });
          }
        }
      }

      setData({
        categories: (catRes.data || []) as Category[],
        events: normalizedEvents,
        exceptions: normalizedExceptions,
        subEvents: (subRes.data || []) as SubEvent[],
        todos: todoRows.map((r) => normalizeTodoRow(r, extras)),
        completions: (compRes.data || []) as TodoCompletion[],
        attachments: (attRes.data || []) as AttachmentItem[],
        customLists,
        customListItems,
      });
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err && typeof (err as {message: unknown}).message === 'string'
          ? (err as {message: string}).message
          : 'Daten konnten nicht geladen werden.';
      setDataError(msg);
    } finally {
      setDataLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshAll();
    } else {
      setData(EMPTY_DATA);
    }
  }, [user, refreshAll]);

  const signInWithGoogle = async () => {
    if (!supabase) return;
    setAuthError(null);
    const redirectTo = window.location.origin + window.location.pathname;
    const {error} = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {redirectTo},
    });
    if (error) {
      setAuthError(error.message);
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setUser(null);
    setData(EMPTY_DATA);
  };

  // --- Categories ---
  const createCategory = async (name: string, color: string) => {
    if (!supabase || !user) return;
    const {error} = await supabase.from('categories').insert({
      user_id: user.id,
      name: name.trim(),
      color: color.toUpperCase(),
      sort_order: data.categories.length,
    });
    if (error) throw error;
    await refreshAll();
  };

  const updateCategory = async (id: string, name: string, color: string) => {
    if (!supabase || !user) return;
    const {error} = await supabase
      .from('categories')
      .update({name: name.trim(), color: color.toUpperCase()})
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) throw error;
    await refreshAll();
  };

  const deleteCategory = async (id: string) => {
    if (!supabase || !user) return;
    const {error} = await supabase
      .from('categories')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) throw error;
    await refreshAll();
  };

  // --- Save Event (Create or Update single/series) ---
  const saveEvent = async (
    payload: SaveEventPayload
  ): Promise<
    | {
        eventId: string;
        subEventIds: Record<string, string>;
        todoIds: Array<string | undefined>;
        attachmentIds: Array<string | undefined>;
      }
    | undefined
  > => {
    if (!supabase || !user) return undefined;

    if (payload.eventId && payload.scope === 'single' && payload.occurrenceDate) {
      const {error} = await supabase.from('event_exceptions').upsert(
        {
          user_id: user.id,
          event_id: payload.eventId,
          occurrence_date: payload.occurrenceDate,
          is_deleted: false,
          override_title: payload.title.trim(),
          override_start_at: payload.start_at,
          override_end_at: payload.end_at,
        },
        {onConflict: 'event_id,occurrence_date'}
      );
      if (error) throw error;
      await refreshAll({silent: true});
      return {
        eventId: payload.eventId,
        subEventIds: {},
        todoIds: payload.todos.map((t) => t.id),
        attachmentIds: payload.attachments.map((a) => a.id),
      };
    }

    let eventId = payload.eventId;

    if (eventId) {
      const {error} = await supabase
        .from('events')
        .update({
          title: payload.title.trim(),
          category_id: payload.category_id,
          custom_color: payload.custom_color,
          start_at: payload.start_at,
          end_at: payload.end_at,
          recurrence_rule: payload.recurrence_rule,
        })
        .eq('id', eventId)
        .eq('user_id', user.id);
      if (error) throw error;
    } else {
      const {data: inserted, error} = await supabase
        .from('events')
        .insert({
          user_id: user.id,
          title: payload.title.trim(),
          category_id: payload.category_id,
          custom_color: payload.custom_color,
          start_at: payload.start_at,
          end_at: payload.end_at,
          recurrence_rule: payload.recurrence_rule,
        })
        .select('id')
        .single();
      if (error) throw error;
      eventId = inserted.id as string;
    }

    // Sync sub-events
    const existingSubIds = data.subEvents
      .filter((se) => se.event_id === eventId)
      .map((se) => se.id);
    const keptSubIds = new Set(payload.subEvents.map((s) => s.id).filter(Boolean) as string[]);
    const subIdsToDelete = existingSubIds.filter((id) => !keptSubIds.has(id));
    if (subIdsToDelete.length > 0) {
      await supabase.from('sub_events').delete().in('id', subIdsToDelete).eq('user_id', user.id);
    }

    const tempKeyToSubId = new Map<string, string>();
    for (let i = 0; i < payload.subEvents.length; i++) {
      const se = payload.subEvents[i];
      if (!se.title.trim()) continue;
      if (se.id) {
        const {error} = await supabase
          .from('sub_events')
          .update({
            title: se.title.trim(),
            start_time: se.start_time || null,
            end_time: se.end_time || null,
            sort_order: i,
          })
          .eq('id', se.id)
          .eq('user_id', user.id);
        if (error) throw error;
        tempKeyToSubId.set(se.tempKey, se.id);
      } else {
        const {data: insertedSub, error} = await supabase
          .from('sub_events')
          .insert({
            user_id: user.id,
            event_id: eventId,
            title: se.title.trim(),
            start_time: se.start_time || null,
            end_time: se.end_time || null,
            sort_order: i,
          })
          .select('id')
          .single();
        if (error) throw error;
        tempKeyToSubId.set(se.tempKey, insertedSub.id as string);
      }
    }

    // Sync event todos
    const startLocalDate = toLocalDateStr(new Date(payload.start_at));
    const existingTodoIds = data.todos
      .filter((t) => {
        if (t.event_id !== eventId) return false;
        if (!payload.recurrence_rule || !t.due_date) return true;
        return t.due_date === payload.occurrenceDate || t.due_date === startLocalDate;
      })
      .map((t) => t.id);
    const keptTodoIds = new Set(payload.todos.map((t) => t.id).filter(Boolean) as string[]);
    const todoIdsToDelete = existingTodoIds.filter((id) => !keptTodoIds.has(id));
    if (todoIdsToDelete.length > 0) {
      await supabase.from('todos').delete().in('id', todoIdsToDelete).eq('user_id', user.id);
    }

    const savedTodoIds: Array<string | undefined> = [];
    for (let i = 0; i < payload.todos.length; i++) {
      const td = payload.todos[i];
      if (!td.title.trim()) {
        savedTodoIds.push(td.id);
        continue;
      }
      const resolvedSubId = td.subEventKey ? tempKeyToSubId.get(td.subEventKey) || null : null;
      const resolvedDueDate = payload.recurrence_rule ? (td.due_date ?? null) : null;
      const priority = (td.priority === 3 ? 3 : td.priority === 2 ? 2 : 1) as TodoPriority;
      const isStarred = Boolean(td.is_starred);
      const isBirthday = Boolean(td.is_birthday);
      const subtasks = td.subtasks ?? [];

      if (td.id) {
        const {error} = await supabase
          .from('todos')
          .update({
            title: td.title.trim(),
            sub_event_id: resolvedSubId,
            due_date: resolvedDueDate,
            sort_order: i,
            priority,
            is_starred: isStarred,
            is_birthday: isBirthday,
            subtasks,
            recurrence_rule: td.recurrence_rule,
          })
          .eq('id', td.id)
          .eq('user_id', user.id);

        if (error && isMissingSchemaError(error)) {
          setSchemaNeedsMigration(true);
          writeTodoExtrasFallback(td.id, {
            priority,
            is_starred: isStarred,
            is_birthday: isBirthday,
            subtasks,
          });
          const {error: retryErr} = await supabase
            .from('todos')
            .update({
              title: td.title.trim(),
              sub_event_id: resolvedSubId,
              due_date: resolvedDueDate,
              sort_order: i,
              recurrence_rule: td.recurrence_rule,
            })
            .eq('id', td.id)
            .eq('user_id', user.id);
          if (retryErr) throw retryErr;
        } else if (error) {
          throw error;
        }
        savedTodoIds.push(td.id);
      } else {
        const {data: insertedTodo, error} = await supabase
          .from('todos')
          .insert({
            user_id: user.id,
            event_id: eventId,
            sub_event_id: resolvedSubId,
            due_date: resolvedDueDate,
            title: td.title.trim(),
            sort_order: i,
            priority,
            is_starred: isStarred,
            is_birthday: isBirthday,
            subtasks,
            recurrence_rule: td.recurrence_rule,
          })
          .select('id')
          .single();

        if (error && isMissingSchemaError(error)) {
          setSchemaNeedsMigration(true);
          const {data: retryInserted, error: retryErr} = await supabase
            .from('todos')
            .insert({
              user_id: user.id,
              event_id: eventId,
              sub_event_id: resolvedSubId,
              due_date: resolvedDueDate,
              title: td.title.trim(),
              sort_order: i,
              recurrence_rule: td.recurrence_rule,
            })
            .select('id')
            .single();
          if (retryErr) throw retryErr;
          const newId = retryInserted.id as string;
          writeTodoExtrasFallback(newId, {
            priority,
            is_starred: isStarred,
            is_birthday: isBirthday,
            subtasks,
          });
          savedTodoIds.push(newId);
        } else if (error) {
          throw error;
        } else {
          savedTodoIds.push(insertedTodo.id as string);
        }
      }
    }

    // Sync attachments
    const existingAtts = data.attachments.filter((a) => a.event_id === eventId);
    const keptAttIds = new Set(payload.attachments.map((a) => a.id).filter(Boolean) as string[]);
    const attsToDelete = existingAtts.filter((a) => !keptAttIds.has(a.id));
    for (const delAtt of attsToDelete) {
      if (delAtt.storage_path) {
        await supabase.storage.from('attachments').remove([delAtt.storage_path]);
      }
      await supabase.from('attachments').delete().eq('id', delAtt.id).eq('user_id', user.id);
    }

    const savedAttachmentIds: Array<string | undefined> = [];
    for (let i = 0; i < payload.attachments.length; i++) {
      const att = payload.attachments[i];
      const resolvedSubId = att.subEventKey ? tempKeyToSubId.get(att.subEventKey) || null : null;

      if (att.type === 'link') {
        const safeUrl = sanitizeExternalUrl(att.url || '');
        if (!safeUrl) {
          savedAttachmentIds.push(att.id);
          continue;
        }
        if (att.id) {
          await supabase
            .from('attachments')
            .update({
              title: att.title.trim() || safeUrl,
              url: safeUrl,
              sub_event_id: resolvedSubId,
              sort_order: i,
            })
            .eq('id', att.id)
            .eq('user_id', user.id);
          savedAttachmentIds.push(att.id);
        } else {
          const {data: insertedAtt} = await supabase
            .from('attachments')
            .insert({
              user_id: user.id,
              event_id: eventId,
              sub_event_id: resolvedSubId,
              type: 'link',
              title: att.title.trim() || safeUrl,
              url: safeUrl,
              sort_order: i,
            })
            .select('id')
            .single();
          savedAttachmentIds.push(insertedAtt?.id as string | undefined);
        }
      } else if (att.type === 'file') {
        let storagePath = att.storage_path;
        let mimeType = att.mime_type;
        let fileSize = att.file_size;

        if (att.pendingFile) {
          const cleanName = att.pendingFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const path = `${user.id}/${crypto.randomUUID()}-${cleanName}`;
          const {error: upErr} = await supabase.storage
            .from('attachments')
            .upload(path, att.pendingFile, {upsert: false});
          if (upErr) throw upErr;
          storagePath = path;
          mimeType = att.pendingFile.type || 'application/octet-stream';
          fileSize = att.pendingFile.size;
        }

        if (!storagePath) {
          savedAttachmentIds.push(att.id);
          continue;
        }

        if (att.id) {
          await supabase
            .from('attachments')
            .update({
              title: att.title.trim() || 'Dokument',
              sub_event_id: resolvedSubId,
              sort_order: i,
            })
            .eq('id', att.id)
            .eq('user_id', user.id);
          savedAttachmentIds.push(att.id);
        } else {
          const {data: insertedAtt} = await supabase
            .from('attachments')
            .insert({
              user_id: user.id,
              event_id: eventId,
              sub_event_id: resolvedSubId,
              type: 'file',
              title: att.title.trim() || att.pendingFile?.name || 'Dokument',
              storage_path: storagePath,
              mime_type: mimeType,
              file_size: fileSize,
              sort_order: i,
            })
            .select('id')
            .single();
          savedAttachmentIds.push(insertedAtt?.id as string | undefined);
        }
      } else {
        savedAttachmentIds.push(att.id);
      }
    }

    await refreshAll({silent: true});
    return {
      eventId: eventId as string,
      subEventIds: Object.fromEntries(tempKeyToSubId.entries()),
      todoIds: savedTodoIds,
      attachmentIds: savedAttachmentIds,
    };
  };

  const moveOrResizeOccurrence = async (
    event: CalendarEvent,
    occurrenceDate: string,
    newStartIso: string,
    newEndIso: string,
    scope: 'single' | 'series'
  ) => {
    if (!supabase || !user) return;

    if (event.recurrence_rule && scope === 'single') {
      const {error} = await supabase.from('event_exceptions').upsert(
        {
          user_id: user.id,
          event_id: event.id,
          occurrence_date: occurrenceDate,
          is_deleted: false,
          override_start_at: newStartIso,
          override_end_at: newEndIso,
        },
        {onConflict: 'event_id,occurrence_date'}
      );
      if (error) throw error;
    } else {
      const {error} = await supabase
        .from('events')
        .update({start_at: newStartIso, end_at: newEndIso})
        .eq('id', event.id)
        .eq('user_id', user.id);
      if (error) throw error;
    }

    await refreshAll();
  };

  const setEventCancelled = async (
    event: CalendarEvent,
    occurrenceDate: string,
    scope: 'single' | 'series',
    cancelled: boolean
  ) => {
    if (!supabase || !user) return;

    if (event.recurrence_rule && scope === 'single') {
      const fbKey = `${event.id}::${occurrenceDate}`;
      const existingEx = data.exceptions.find(
        (ex) => ex.event_id === event.id && ex.occurrence_date === occurrenceDate
      );

      setData((prev) => {
        const exists = prev.exceptions.some(
          (ex) => ex.event_id === event.id && ex.occurrence_date === occurrenceDate
        );
        const nextExceptions = exists
          ? prev.exceptions.map((ex) =>
              ex.event_id === event.id && ex.occurrence_date === occurrenceDate
                ? {...ex, is_cancelled: cancelled, is_deleted: false}
                : ex
            )
          : [
              ...prev.exceptions,
              {
                id: `temp-ex-${crypto.randomUUID()}`,
                user_id: user.id,
                event_id: event.id,
                occurrence_date: occurrenceDate,
                is_deleted: false,
                is_cancelled: cancelled,
                override_title: null,
                override_start_at: null,
                override_end_at: null,
              },
            ];
        return {...prev, exceptions: nextExceptions};
      });

      const {error} = await supabase.from('event_exceptions').upsert(
        {
          user_id: user.id,
          event_id: event.id,
          occurrence_date: occurrenceDate,
          is_deleted: false,
          is_cancelled: cancelled,
          override_title: existingEx?.override_title ?? null,
          override_start_at: existingEx?.override_start_at ?? null,
          override_end_at: existingEx?.override_end_at ?? null,
        },
        {onConflict: 'event_id,occurrence_date'}
      );
      if (error && isMissingSchemaError(error)) {
        setSchemaNeedsMigration(true);
        const fb = readCancelledEventsFallback();
        fb.exceptions[fbKey] = cancelled;
        writeCancelledEventsFallback(fb);
        return;
      }
      if (error) {
        await refreshAll({silent: true});
        throw error;
      }
      await refreshAll({silent: true});
      return;
    }

    // Series or single non-recurring event
    setData((prev) => ({
      ...prev,
      events: prev.events.map((ev) =>
        ev.id === event.id ? {...ev, is_cancelled: cancelled} : ev
      ),
      exceptions: prev.exceptions.map((ex) =>
        ex.event_id === event.id ? {...ex, is_cancelled: null} : ex
      ),
    }));

    const {error} = await supabase
      .from('events')
      .update({is_cancelled: cancelled})
      .eq('id', event.id)
      .eq('user_id', user.id);

    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      const fb = readCancelledEventsFallback();
      fb.events[event.id] = cancelled;
      writeCancelledEventsFallback(fb);
      return;
    }
    if (error) {
      await refreshAll({silent: true});
      throw error;
    }
    if (event.recurrence_rule) {
      await supabase
        .from('event_exceptions')
        .update({is_cancelled: null})
        .eq('event_id', event.id)
        .eq('user_id', user.id);
    }
    await refreshAll({silent: true});
  };

  const updateEventRecurrence = async (
    eventId: string,
    recurrenceRule: RecurrenceRule | null
  ) => {
    if (!supabase || !user) return;
    setData((prev) => ({
      ...prev,
      events: prev.events.map((ev) =>
        ev.id === eventId ? {...ev, recurrence_rule: recurrenceRule} : ev
      ),
    }));
    const {error} = await supabase
      .from('events')
      .update({recurrence_rule: recurrenceRule})
      .eq('id', eventId)
      .eq('user_id', user.id);
    if (error) {
      await refreshAll({silent: true});
      throw error;
    }
    await refreshAll({silent: true});
  };

  const updateEventDetails = async (
    event: CalendarEvent,
    occurrenceDate: string,
    scope: 'single' | 'series',
    patch: {
      title?: string;
      category_id?: string | null;
      custom_color?: string | null;
    }
  ) => {
    if (!supabase || !user) return;

    if (event.recurrence_rule && scope === 'single' && typeof patch.title === 'string') {
      const cleanTitle = patch.title.trim();
      if (!cleanTitle) return;
      const existingEx = data.exceptions.find(
        (ex) => ex.event_id === event.id && ex.occurrence_date === occurrenceDate
      );
      setData((prev) => {
        const exists = prev.exceptions.some(
          (ex) => ex.event_id === event.id && ex.occurrence_date === occurrenceDate
        );
        const nextExceptions = exists
          ? prev.exceptions.map((ex) =>
              ex.event_id === event.id && ex.occurrence_date === occurrenceDate
                ? {...ex, override_title: cleanTitle, is_deleted: false}
                : ex
            )
          : [
              ...prev.exceptions,
              {
                id: `temp-ex-${crypto.randomUUID()}`,
                user_id: user.id,
                event_id: event.id,
                occurrence_date: occurrenceDate,
                is_deleted: false,
                is_cancelled: null,
                override_title: cleanTitle,
                override_start_at: null,
                override_end_at: null,
              },
            ];
        return {...prev, exceptions: nextExceptions};
      });

      const {error} = await supabase.from('event_exceptions').upsert(
        {
          user_id: user.id,
          event_id: event.id,
          occurrence_date: occurrenceDate,
          is_deleted: false,
          override_title: cleanTitle,
          override_start_at: existingEx?.override_start_at ?? null,
          override_end_at: existingEx?.override_end_at ?? null,
        },
        {onConflict: 'event_id,occurrence_date'}
      );
      if (error) {
        await refreshAll({silent: true});
        throw error;
      }
      await refreshAll({silent: true});
      return;
    }

    const dbPatch: Record<string, unknown> = {};
    if (typeof patch.title === 'string') {
      const clean = patch.title.trim();
      if (!clean) return;
      dbPatch.title = clean;
    }
    if ('category_id' in patch) dbPatch.category_id = patch.category_id ?? null;
    if ('custom_color' in patch) dbPatch.custom_color = patch.custom_color ?? null;

    if (Object.keys(dbPatch).length === 0) return;

    setData((prev) => ({
      ...prev,
      events: prev.events.map((ev) =>
        ev.id === event.id ? ({...ev, ...dbPatch} as CalendarEvent) : ev
      ),
    }));

    const {error} = await supabase
      .from('events')
      .update(dbPatch)
      .eq('id', event.id)
      .eq('user_id', user.id);
    if (error) {
      await refreshAll({silent: true});
      throw error;
    }
    await refreshAll({silent: true});
  };

  const addEventAttachment = async (
    eventId: string,
    payload: {
      type: 'link' | 'file';
      title: string;
      url?: string | null;
      pendingFile?: File;
      sub_event_id?: string | null;
    }
  ) => {
    if (!supabase || !user) return;
    const nextOrder = data.attachments.filter((a) => a.event_id === eventId).length;
    const subEventId = payload.sub_event_id || null;

    if (payload.type === 'link') {
      const safeUrl = sanitizeExternalUrl(payload.url || '');
      if (!safeUrl) {
        throw new Error('Bitte einen Link oder Text eingeben.');
      }
      const {data: inserted, error} = await supabase
        .from('attachments')
        .insert({
          user_id: user.id,
          event_id: eventId,
          sub_event_id: subEventId,
          type: 'link',
          title: payload.title.trim() || safeUrl,
          url: safeUrl,
          sort_order: nextOrder,
        })
        .select('*')
        .single();
      if (error) throw error;
      setData((prev) => ({
        ...prev,
        attachments: [...prev.attachments, inserted as AttachmentItem],
      }));
      return;
    }

    if (payload.type === 'file' && payload.pendingFile) {
      const cleanName = payload.pendingFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${user.id}/${crypto.randomUUID()}-${cleanName}`;
      const {error: upErr} = await supabase.storage
        .from('attachments')
        .upload(path, payload.pendingFile, {upsert: false});
      if (upErr) throw upErr;

      const {data: inserted, error} = await supabase
        .from('attachments')
        .insert({
          user_id: user.id,
          event_id: eventId,
          sub_event_id: subEventId,
          type: 'file',
          title: payload.title.trim() || payload.pendingFile.name || 'Dokument',
          storage_path: path,
          mime_type: payload.pendingFile.type || 'application/octet-stream',
          file_size: payload.pendingFile.size,
          sort_order: nextOrder,
        })
        .select('*')
        .single();
      if (error) throw error;
      setData((prev) => ({
        ...prev,
        attachments: [...prev.attachments, inserted as AttachmentItem],
      }));
    }
  };

  const deleteEventAttachment = async (attachment: AttachmentItem) => {
    if (!supabase || !user) return;
    setData((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((a) => a.id !== attachment.id),
    }));
    if (attachment.storage_path) {
      await supabase.storage.from('attachments').remove([attachment.storage_path]);
    }
    const {error} = await supabase
      .from('attachments')
      .delete()
      .eq('id', attachment.id)
      .eq('user_id', user.id);
    if (error) {
      await refreshAll({silent: true});
      throw error;
    }
  };

  const createSubEvent = async (
    eventId: string,
    title: string,
    startTime?: string,
    endTime?: string
  ) => {
    if (!supabase || !user || !title.trim()) return;
    const nextOrder = data.subEvents.filter((se) => se.event_id === eventId).length;
    const {data: inserted, error} = await supabase
      .from('sub_events')
      .insert({
        user_id: user.id,
        event_id: eventId,
        title: title.trim(),
        start_time: startTime?.trim() || null,
        end_time: endTime?.trim() || null,
        sort_order: nextOrder,
      })
      .select('*')
      .single();
    if (error) throw error;
    setData((prev) => ({
      ...prev,
      subEvents: [...prev.subEvents, inserted as SubEvent],
    }));
  };

  const updateSubEvent = async (
    subEventId: string,
    patch: {title?: string; start_time?: string | null; end_time?: string | null}
  ) => {
    if (!supabase || !user) return;
    const dbPatch: Record<string, unknown> = {};
    if (typeof patch.title === 'string') {
      const clean = patch.title.trim();
      if (clean) dbPatch.title = clean;
    }
    if ('start_time' in patch) dbPatch.start_time = patch.start_time?.trim() || null;
    if ('end_time' in patch) dbPatch.end_time = patch.end_time?.trim() || null;
    if (Object.keys(dbPatch).length === 0) return;

    setData((prev) => ({
      ...prev,
      subEvents: prev.subEvents.map((se) =>
        se.id === subEventId ? ({...se, ...dbPatch} as SubEvent) : se
      ),
    }));

    const {error} = await supabase
      .from('sub_events')
      .update(dbPatch)
      .eq('id', subEventId)
      .eq('user_id', user.id);
    if (error) {
      await refreshAll({silent: true});
      throw error;
    }
  };

  const deleteEvent = async (
    event: CalendarEvent,
    occurrenceDate: string,
    scope: 'single' | 'series'
  ) => {
    if (!supabase || !user) return;
    if (event.recurrence_rule && scope === 'single') {
      const {error} = await supabase.from('event_exceptions').upsert(
        {
          user_id: user.id,
          event_id: event.id,
          occurrence_date: occurrenceDate,
          is_deleted: true,
        },
        {onConflict: 'event_id,occurrence_date'}
      );
      if (error) throw error;
    } else {
      const eventAtts = data.attachments.filter((a) => a.event_id === event.id && a.storage_path);
      if (eventAtts.length > 0) {
        await supabase.storage
          .from('attachments')
          .remove(eventAtts.map((a) => a.storage_path as string));
      }
      const {error} = await supabase
        .from('events')
        .delete()
        .eq('id', event.id)
        .eq('user_id', user.id);
      if (error) throw error;
    }
    await refreshAll();
  };

  // --- Todos & Date-Specific Completions ---
  const setTodoCompleted = async (todoId: string, dateStr: string, completed: boolean) => {
    if (!supabase || !user) return;

    const existing = data.completions.find(
      (c) => c.todo_id === todoId && c.completed_date === dateStr
    );

    if (completed && existing) return;
    if (!completed && !existing) return;

    if (!completed && existing) {
      setData((prev) => ({
        ...prev,
        completions: prev.completions.filter((c) => c.id !== existing.id),
      }));
      const {error} = await supabase
        .from('todo_completions')
        .delete()
        .eq('id', existing.id)
        .eq('user_id', user.id);
      if (error) {
        await refreshAll();
        throw error;
      }
    } else if (completed && !existing) {
      const optimistic: TodoCompletion = {
        id: `temp-${crypto.randomUUID()}`,
        user_id: user.id,
        todo_id: todoId,
        completed_date: dateStr,
        completed_at: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        completions: [...prev.completions, optimistic],
      }));
      const {data: inserted, error} = await supabase
        .from('todo_completions')
        .insert({
          user_id: user.id,
          todo_id: todoId,
          completed_date: dateStr,
        })
        .select('*')
        .single();
      if (error) {
        await refreshAll();
        throw error;
      }
      setData((prev) => ({
        ...prev,
        completions: prev.completions.map((c) =>
          c.id === optimistic.id ? (inserted as TodoCompletion) : c
        ),
      }));
    }
  };

  const toggleTodoCompletion = async (todoId: string, dateStr: string) => {
    const existing = data.completions.some(
      (c) => c.todo_id === todoId && c.completed_date === dateStr
    );
    await setTodoCompleted(todoId, dateStr, !existing);
  };

  const createLooseTodo = async (
    title: string,
    dueDate: string,
    recurrenceRule: RecurrenceRule | null = null,
    priority: TodoPriority = 1,
    subtasks: TodoSubtask[] = [],
    isStarred = false
  ) => {
    if (!supabase || !user || !title.trim()) return;
    const normPriority = (priority === 3 ? 3 : priority === 2 ? 2 : 1) as TodoPriority;
    const sortOrder = data.todos.filter((t) => t.event_id === null).length;
    const {error} = await supabase.from('todos').insert({
      user_id: user.id,
      event_id: null,
      sub_event_id: null,
      due_date: dueDate,
      title: title.trim(),
      sort_order: sortOrder,
      priority: normPriority,
      is_starred: isStarred,
      is_birthday: false,
      subtasks,
      recurrence_rule: recurrenceRule,
    });
    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      const {data: inserted, error: retryErr} = await supabase
        .from('todos')
        .insert({
          user_id: user.id,
          event_id: null,
          sub_event_id: null,
          due_date: dueDate,
          title: title.trim(),
          sort_order: sortOrder,
          recurrence_rule: recurrenceRule,
        })
        .select('id')
        .single();
      if (retryErr) throw retryErr;
      writeTodoExtrasFallback(inserted.id as string, {
        priority: normPriority,
        is_starred: isStarred,
        is_birthday: false,
        subtasks,
      });
    } else if (error) {
      throw error;
    }
    await refreshAll({silent: true});
  };

  const createEventTodo = async (
    eventId: string,
    subEventId: string | null,
    title: string,
    priority: TodoPriority = 1,
    subtasks: TodoSubtask[] = [],
    isStarred = false
  ) => {
    if (!supabase || !user || !title.trim()) return;
    const normPriority = (priority === 3 ? 3 : priority === 2 ? 2 : 1) as TodoPriority;
    const nextOrder = data.todos.filter((t) => t.event_id === eventId).length;
    const {error} = await supabase.from('todos').insert({
      user_id: user.id,
      event_id: eventId,
      sub_event_id: subEventId,
      due_date: null,
      title: title.trim(),
      sort_order: nextOrder,
      priority: normPriority,
      is_starred: isStarred,
      is_birthday: false,
      subtasks,
      recurrence_rule: null,
    });
    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      const {data: inserted, error: retryErr} = await supabase
        .from('todos')
        .insert({
          user_id: user.id,
          event_id: eventId,
          sub_event_id: subEventId,
          due_date: null,
          title: title.trim(),
          sort_order: nextOrder,
          recurrence_rule: null,
        })
        .select('id')
        .single();
      if (retryErr) throw retryErr;
      writeTodoExtrasFallback(inserted.id as string, {
        priority: normPriority,
        is_starred: isStarred,
        is_birthday: false,
        subtasks,
      });
    } else if (error) {
      throw error;
    }
    await refreshAll({silent: true});
  };

  const updateTodoFields = async (
    todoId: string,
    patch: {
      title?: string;
      priority?: TodoPriority;
      subtasks?: TodoSubtask[];
      is_starred?: boolean;
      is_birthday?: boolean;
    }
  ) => {
    if (!supabase || !user) return;
    setData((prev) => ({
      ...prev,
      todos: prev.todos.map((t) => (t.id === todoId ? {...t, ...patch} : t)),
    }));
    const dbPatch: Record<string, unknown> = {};
    if (typeof patch.title === 'string') dbPatch.title = patch.title.trim();
    if (typeof patch.priority === 'number') dbPatch.priority = patch.priority;
    if (typeof patch.is_starred === 'boolean') dbPatch.is_starred = patch.is_starred;
    if (typeof patch.is_birthday === 'boolean') dbPatch.is_birthday = patch.is_birthday;
    if (Array.isArray(patch.subtasks)) dbPatch.subtasks = patch.subtasks;

    const {error} = await supabase
      .from('todos')
      .update(dbPatch)
      .eq('id', todoId)
      .eq('user_id', user.id);

    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      writeTodoExtrasFallback(todoId, {
        priority: patch.priority,
        is_starred: patch.is_starred,
        is_birthday: patch.is_birthday,
        subtasks: patch.subtasks,
      });
      if (typeof patch.title === 'string') {
        await supabase
          .from('todos')
          .update({title: patch.title.trim()})
          .eq('id', todoId)
          .eq('user_id', user.id);
      }
      return;
    }
    if (error) {
      await refreshAll({silent: true});
      throw error;
    }
  };

  const toggleTodoSubtask = async (
    todoId: string,
    subtaskId: string,
    dateStr: string,
    isRecurringContext: boolean
  ) => {
    const todo = data.todos.find((t) => t.id === todoId);
    if (!todo) return;
    const nextSubtasks = (todo.subtasks || []).map((st) => {
      if (st.id !== subtaskId) return st;
      if (isRecurringContext) {
        const dates = st.completed_dates || [];
        const exists = dates.includes(dateStr);
        return {
          ...st,
          completed_dates: exists ? dates.filter((d) => d !== dateStr) : [...dates, dateStr],
        };
      }
      return {
        ...st,
        completed: !st.completed,
      };
    });
    await updateTodoFields(todoId, {subtasks: nextSubtasks});
  };

  const addTodoSubtask = async (todoId: string, title: string) => {
    if (!title.trim()) return;
    const todo = data.todos.find((t) => t.id === todoId);
    if (!todo) return;
    const nextSubtasks: TodoSubtask[] = [
      ...(todo.subtasks || []),
      {
        id: crypto.randomUUID(),
        title: title.trim(),
        completed: false,
        completed_dates: [],
      },
    ];
    await updateTodoFields(todoId, {subtasks: nextSubtasks});
  };

  const deleteTodoSubtask = async (todoId: string, subtaskId: string) => {
    const todo = data.todos.find((t) => t.id === todoId);
    if (!todo) return;
    const nextSubtasks = (todo.subtasks || []).filter((st) => st.id !== subtaskId);
    await updateTodoFields(todoId, {subtasks: nextSubtasks});
  };

  const reorderEventTodos = async (
    orderedTodoIds: string[],
    priorityUpdates?: Record<string, TodoPriority>
  ) => {
    if (!supabase || !user || orderedTodoIds.length === 0) return;
    const orderMap = new Map<string, number>();
    orderedTodoIds.forEach((id, idx) => orderMap.set(id, idx));

    setData((prev) => ({
      ...prev,
      todos: prev.todos.map((t) => {
        if (!orderMap.has(t.id)) return t;
        const nextPrio = priorityUpdates?.[t.id];
        return {
          ...t,
          sort_order: orderMap.get(t.id)!,
          ...(typeof nextPrio === 'number' ? {priority: nextPrio} : {}),
        };
      }),
    }));

    const results = await Promise.all(
      orderedTodoIds.map((id, idx) => {
        const nextPrio = priorityUpdates?.[id];
        const patch: Record<string, unknown> = {sort_order: idx};
        if (typeof nextPrio === 'number') patch.priority = nextPrio;
        return supabase!
          .from('todos')
          .update(patch)
          .eq('id', id)
          .eq('user_id', user.id);
      })
    );

    const missingCol = results.find((r) => r.error && isMissingSchemaError(r.error));
    if (missingCol && priorityUpdates) {
      setSchemaNeedsMigration(true);
      for (const [tid, prio] of Object.entries(priorityUpdates)) {
        writeTodoExtrasFallback(tid, {priority: prio});
      }
      await Promise.all(
        orderedTodoIds.map((id, idx) =>
          supabase!
            .from('todos')
            .update({sort_order: idx})
            .eq('id', id)
            .eq('user_id', user.id)
        )
      );
    }
  };

  const reassignTodo = async (
    todoId: string,
    targetEventId: string | null,
    targetSubEventId: string | null,
    fallbackDueDate?: string
  ) => {
    if (!supabase || !user) return;
    const updateFields = targetEventId
      ? {
          event_id: targetEventId,
          sub_event_id: targetSubEventId,
          due_date: null,
        }
      : {
          event_id: null,
          sub_event_id: null,
          due_date: fallbackDueDate || new Date().toISOString().slice(0, 10),
        };
    const {error} = await supabase
      .from('todos')
      .update(updateFields)
      .eq('id', todoId)
      .eq('user_id', user.id);
    if (error) throw error;
    await refreshAll({silent: true});
  };

  const updateTodoRecurrence = async (todoId: string, recurrenceRule: RecurrenceRule | null) => {
    if (!supabase || !user) return;
    const {error} = await supabase
      .from('todos')
      .update({recurrence_rule: recurrenceRule})
      .eq('id', todoId)
      .eq('user_id', user.id);
    if (error) throw error;
    await refreshAll();
  };

  const deleteTodo = async (todoId: string) => {
    if (!supabase || !user) return;
    setData((prev) => ({
      ...prev,
      todos: prev.todos.filter((t) => t.id !== todoId),
      completions: prev.completions.filter((c) => c.todo_id !== todoId),
    }));
    const {error} = await supabase
      .from('todos')
      .delete()
      .eq('id', todoId)
      .eq('user_id', user.id);
    if (error) {
      await refreshAll({silent: true});
      throw error;
    }
  };

  // --- Custom Lists (Independent from Calendar & Calendar Todos) ---
  const createCustomList = async (title: string, color: string) => {
    if (!supabase || !user || !title.trim()) return null;
    const nextOrder = data.customLists.length;
    const {data: inserted, error} = await supabase
      .from('custom_lists')
      .insert({
        user_id: user.id,
        title: title.trim(),
        color: color.toUpperCase(),
        sort_order: nextOrder,
      })
      .select('*')
      .single();

    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      const localList: CustomList = {
        id: crypto.randomUUID(),
        user_id: user.id,
        title: title.trim(),
        color: color.toUpperCase(),
        sort_order: nextOrder,
        created_at: new Date().toISOString(),
      };
      setData((prev) => {
        const nextLists = [...prev.customLists, localList];
        writeCustomListsFallback(nextLists, prev.customListItems);
        return {...prev, customLists: nextLists};
      });
      return localList;
    }
    if (error) throw error;
    const created = inserted as CustomList;
    setData((prev) => ({...prev, customLists: [...prev.customLists, created]}));
    return created;
  };

  const updateCustomList = async (id: string, title: string, color: string) => {
    if (!supabase || !user || !title.trim()) return;
    setData((prev) => {
      const nextLists = prev.customLists.map((l) =>
        l.id === id ? {...l, title: title.trim(), color: color.toUpperCase()} : l
      );
      if (schemaNeedsMigration) writeCustomListsFallback(nextLists, prev.customListItems);
      return {...prev, customLists: nextLists};
    });

    if (schemaNeedsMigration) return;
    const {error} = await supabase
      .from('custom_lists')
      .update({title: title.trim(), color: color.toUpperCase()})
      .eq('id', id)
      .eq('user_id', user.id);
    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      return;
    }
    if (error) throw error;
  };

  const deleteCustomList = async (id: string) => {
    if (!supabase || !user) return;
    setData((prev) => {
      const nextLists = prev.customLists.filter((l) => l.id !== id);
      const nextItems = prev.customListItems.filter((it) => it.list_id !== id);
      if (schemaNeedsMigration) writeCustomListsFallback(nextLists, nextItems);
      return {...prev, customLists: nextLists, customListItems: nextItems};
    });

    if (schemaNeedsMigration) return;
    const {error} = await supabase
      .from('custom_lists')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      return;
    }
    if (error) throw error;
  };

  const createCustomListItem = async (
    listId: string,
    title: string,
    priority: TodoPriority = 1,
    subtasks: TodoSubtask[] = []
  ) => {
    if (!supabase || !user || !title.trim()) return;
    const normPriority = (priority === 3 ? 3 : priority === 2 ? 2 : 1) as TodoPriority;
    const nextOrder = data.customListItems.filter((it) => it.list_id === listId).length;
    const {data: inserted, error} = await supabase
      .from('custom_list_items')
      .insert({
        user_id: user.id,
        list_id: listId,
        title: title.trim(),
        is_done: false,
        priority: normPriority,
        subtasks,
        sort_order: nextOrder,
      })
      .select('*')
      .single();

    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      const localItem: CustomListItem = {
        id: crypto.randomUUID(),
        user_id: user.id,
        list_id: listId,
        title: title.trim(),
        is_done: false,
        priority: normPriority,
        subtasks,
        sort_order: nextOrder,
        created_at: new Date().toISOString(),
      };
      setData((prev) => {
        const nextItems = [...prev.customListItems, localItem];
        writeCustomListsFallback(prev.customLists, nextItems);
        return {...prev, customListItems: nextItems};
      });
      return;
    }
    if (error) throw error;
    const created = normalizeCustomListItemRow(inserted as Record<string, unknown>);
    setData((prev) => ({...prev, customListItems: [...prev.customListItems, created]}));
  };

  const updateCustomListItem = async (
    id: string,
    patch: Partial<Pick<CustomListItem, 'title' | 'is_done' | 'priority' | 'subtasks' | 'sort_order'>>
  ) => {
    if (!supabase || !user) return;
    setData((prev) => {
      const nextItems = prev.customListItems.map((it) =>
        it.id === id ? {...it, ...patch} : it
      );
      if (schemaNeedsMigration) writeCustomListsFallback(prev.customLists, nextItems);
      return {...prev, customListItems: nextItems};
    });

    if (schemaNeedsMigration) return;
    const dbPatch: Record<string, unknown> = {...patch};
    if (typeof patch.title === 'string') dbPatch.title = patch.title.trim();

    const {error} = await supabase
      .from('custom_list_items')
      .update(dbPatch)
      .eq('id', id)
      .eq('user_id', user.id);
    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      return;
    }
    if (error) throw error;
  };

  const deleteCustomListItem = async (id: string) => {
    if (!supabase || !user) return;
    setData((prev) => {
      const nextItems = prev.customListItems.filter((it) => it.id !== id);
      if (schemaNeedsMigration) writeCustomListsFallback(prev.customLists, nextItems);
      return {...prev, customListItems: nextItems};
    });

    if (schemaNeedsMigration) return;
    const {error} = await supabase
      .from('custom_list_items')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error && isMissingSchemaError(error)) {
      setSchemaNeedsMigration(true);
      return;
    }
    if (error) throw error;
  };

  const reorderCustomListItems = async (
    orderedIds: string[],
    priorityUpdates?: Record<string, TodoPriority>
  ) => {
    if (!supabase || !user || orderedIds.length === 0) return;
    const orderMap = new Map<string, number>();
    orderedIds.forEach((id, idx) => orderMap.set(id, idx));

    setData((prev) => {
      const nextItems = prev.customListItems.map((it) => {
        if (!orderMap.has(it.id)) return it;
        const nextPrio = priorityUpdates?.[it.id];
        return {
          ...it,
          sort_order: orderMap.get(it.id)!,
          ...(typeof nextPrio === 'number' ? {priority: nextPrio} : {}),
        };
      });
      if (schemaNeedsMigration) writeCustomListsFallback(prev.customLists, nextItems);
      return {...prev, customListItems: nextItems};
    });

    if (schemaNeedsMigration) return;
    await Promise.all(
      orderedIds.map((id, idx) => {
        const nextPrio = priorityUpdates?.[id];
        const patch: Record<string, unknown> = {sort_order: idx};
        if (typeof nextPrio === 'number') patch.priority = nextPrio;
        return supabase!
          .from('custom_list_items')
          .update(patch)
          .eq('id', id)
          .eq('user_id', user.id);
      })
    );
  };

  const getAttachmentSignedUrl = async (attachment: AttachmentItem): Promise<string | null> => {
    if (attachment.type === 'file' && attachment.storage_path && supabase) {
      const {data: signed, error} = await supabase.storage
        .from('attachments')
        .createSignedUrl(attachment.storage_path, 3600);
      if (error || !signed?.signedUrl) {
        throw error || new Error('Datei-Link konnte nicht erstellt werden.');
      }
      return signed.signedUrl;
    }
    return null;
  };

  const downloadAttachment = async (attachment: AttachmentItem) => {
    if (attachment.type !== 'file' || !attachment.storage_path || !supabase) return;
    const {data: blob, error} = await supabase.storage
      .from('attachments')
      .download(attachment.storage_path);
    if (error || !blob) {
      throw error || new Error('Datei konnte nicht heruntergeladen werden.');
    }
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = attachment.title || 'anhang';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
  };

  const openAttachment = async (attachment: AttachmentItem) => {
    if (attachment.type === 'link' && attachment.url) {
      const href = toOpenableLinkHref(attachment.url);
      if (href) {
        const a = document.createElement('a');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
      }
      return;
    }

    const signedUrl = await getAttachmentSignedUrl(attachment);
    if (signedUrl) {
      const a = document.createElement('a');
      a.href = signedUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  const setDarkMode = useCallback(
    async (enabled: boolean) => {
      setDarkModeState(enabled);
      if (!supabase || !user) return;
      const {error} = await supabase.from('user_settings').upsert(
        {
          user_id: user.id,
          dark_mode: enabled,
          updated_at: new Date().toISOString(),
        },
        {onConflict: 'user_id'}
      );
      if (error && isMissingSchemaError(error)) {
        setSchemaNeedsMigration(true);
        return;
      }
      if (error) {
        throw error;
      }
    },
    [user]
  );

  return {
    isConfigured: isSupabaseConfigured,
    user,
    authLoading,
    authError,
    dataLoading,
    dataError,
    schemaNeedsMigration,
    data,
    darkMode,
    setDarkMode,
    signInWithGoogle,
    signOut,
    refreshAll,
    createCategory,
    updateCategory,
    deleteCategory,
    saveEvent,
    updateEventDetails,
    addEventAttachment,
    deleteEventAttachment,
    moveOrResizeOccurrence,
    setEventCancelled,
    updateEventRecurrence,
    createSubEvent,
    updateSubEvent,
    deleteEvent,
    setTodoCompleted,
    toggleTodoCompletion,
    createLooseTodo,
    createEventTodo,
    updateTodoFields,
    toggleTodoSubtask,
    addTodoSubtask,
    deleteTodoSubtask,
    reorderEventTodos,
    reassignTodo,
    updateTodoRecurrence,
    deleteTodo,
    createCustomList,
    updateCustomList,
    deleteCustomList,
    createCustomListItem,
    updateCustomListItem,
    deleteCustomListItem,
    reorderCustomListItems,
    getAttachmentSignedUrl,
    downloadAttachment,
    openAttachment,
  };
}
