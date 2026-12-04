import {useCallback, useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ALLOWED_EMAIL, isSupabaseConfigured, supabase} from '../lib/supabase';
import type {
  AttachmentItem,
  CalendarEvent,
  Category,
  EventException,
  PlannerDataState,
  RecurrenceRule,
  SubEvent,
  TodoCompletion,
  TodoItem,
} from '../types/planner';
import {sanitizeExternalUrl} from '../utils/color';
import {toLocalDateStr} from '../utils/date';

const EMPTY_DATA: PlannerDataState = {
  categories: [],
  events: [],
  exceptions: [],
  subEvents: [],
  todos: [],
  completions: [],
  attachments: [],
};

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
  const [data, setData] = useState<PlannerDataState>(EMPTY_DATA);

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
        // Sign out outside the synchronous auth listener lock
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
        // Wait for getSession() before treating INITIAL_SESSION(null) as logged out
        // in case OAuth hash exchange is still completing.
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

      setData({
        categories: (catRes.data || []) as Category[],
        events: (evRes.data || []) as CalendarEvent[],
        exceptions: (exRes.data || []) as EventException[],
        subEvents: (subRes.data || []) as SubEvent[],
        todos: (todoRes.data || []) as TodoItem[],
        completions: (compRes.data || []) as TodoCompletion[],
        attachments: (attRes.data || []) as AttachmentItem[],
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

    // Single-occurrence exception update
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

    // Sync event todos (preserve single-date To-Dos belonging to other occurrence dates)
    const startLocalDate = toLocalDateStr(new Date(payload.start_at));
    const existingTodoIds = data.todos
      .filter((t) => {
        if (t.event_id !== eventId) return false;
        if (!payload.recurrence_rule || !t.due_date) return true;
        return (
          t.due_date === payload.occurrenceDate || t.due_date === startLocalDate
        );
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
      if (td.id) {
        const {error} = await supabase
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
        if (error) throw error;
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
            recurrence_rule: td.recurrence_rule,
          })
          .select('id')
          .single();
        if (error) throw error;
        savedTodoIds.push(insertedTodo.id as string);
      }
    }

    // Sync attachments (upload pending files first)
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
      // Remove storage files first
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
  const toggleTodoCompletion = async (todoId: string, dateStr: string) => {
    if (!supabase || !user) return;

    const existing = data.completions.find(
      (c) => c.todo_id === todoId && c.completed_date === dateStr
    );

    if (existing) {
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
    } else {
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

  const createLooseTodo = async (
    title: string,
    dueDate: string,
    recurrenceRule: RecurrenceRule | null = null
  ) => {
    if (!supabase || !user || !title.trim()) return;
    const {error} = await supabase.from('todos').insert({
      user_id: user.id,
      event_id: null,
      sub_event_id: null,
      due_date: dueDate,
      title: title.trim(),
      sort_order: data.todos.filter((t) => t.event_id === null).length,
      recurrence_rule: recurrenceRule,
    });
    if (error) throw error;
    await refreshAll({silent: true});
  };

  const createEventTodo = async (
    eventId: string,
    subEventId: string | null,
    title: string
  ) => {
    if (!supabase || !user || !title.trim()) return;
    const nextOrder = data.todos.filter((t) => t.event_id === eventId).length;
    const {error} = await supabase.from('todos').insert({
      user_id: user.id,
      event_id: eventId,
      sub_event_id: subEventId,
      due_date: null,
      title: title.trim(),
      sort_order: nextOrder,
      recurrence_rule: null,
    });
    if (error) throw error;
    await refreshAll({silent: true});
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
    const {error} = await supabase
      .from('todos')
      .delete()
      .eq('id', todoId)
      .eq('user_id', user.id);
    if (error) throw error;
    await refreshAll();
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
      const safe = sanitizeExternalUrl(attachment.url);
      if (safe) {
        const a = document.createElement('a');
        a.href = safe;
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

  return {
    isConfigured: isSupabaseConfigured,
    user,
    authLoading,
    authError,
    dataLoading,
    dataError,
    data,
    signInWithGoogle,
    signOut,
    refreshAll,
    createCategory,
    updateCategory,
    deleteCategory,
    saveEvent,
    moveOrResizeOccurrence,
    deleteEvent,
    toggleTodoCompletion,
    createLooseTodo,
    createEventTodo,
    reassignTodo,
    updateTodoRecurrence,
    deleteTodo,
    getAttachmentSignedUrl,
    downloadAttachment,
    openAttachment,
  };
}
