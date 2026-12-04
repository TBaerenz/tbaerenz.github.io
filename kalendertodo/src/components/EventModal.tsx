import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  FileText,
  Link2,
  Palette,
  Plus,
  Repeat,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  EventAttachmentDraft,
  EventTodoDraft,
  SaveEventPayload,
  SubEventDraft,
} from '../hooks/usePlannerData';
import type {
  AttachmentItem,
  Category,
  EventOccurrence,
  RecurrenceRule,
} from '../types/planner';
import {computeEventTheme, sanitizeExternalUrl} from '../utils/color';
import {
  dateAndTimeToIso,
  minutesToTimeStr,
  parseLocalDate,
} from '../utils/date';
import {formatRecurrenceSummary} from '../utils/recurrence';
import {ColorWheel} from './ColorWheel';
import {RecurrenceEditor} from './RecurrenceEditor';

interface SaveResult {
  eventId: string;
  subEventIds: Record<string, string>;
  todoIds: Array<string | undefined>;
  attachmentIds: Array<string | undefined>;
}

interface EventModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  initialDate: string;
  initialStartTime: string;
  initialEndTime: string;
  editingOccurrence: EventOccurrence | null;
  focusRecurrenceInitially?: boolean;
  onSave: (payload: SaveEventPayload) => Promise<SaveResult | undefined>;
  onDelete: (
    occurrence: EventOccurrence,
    scope: 'single' | 'series'
  ) => Promise<void>;
  onOpenAttachment?: (att: AttachmentItem) => void;
}

function normalizeTimeForInput(t: string): string {
  return t === '24:00' ? '23:59' : t;
}

export const EventModal: React.FC<EventModalProps> = ({
  isOpen,
  onClose,
  categories,
  initialDate,
  initialStartTime,
  initialEndTime,
  editingOccurrence,
  focusRecurrenceInitially = false,
  onSave,
  onDelete,
  onOpenAttachment,
}) => {
  const [title, setTitle] = useState('');
  const [dateStr, setDateStr] = useState(initialDate);
  const [startTime, setStartTime] = useState(normalizeTimeForInput(initialStartTime));
  const [endTime, setEndTime] = useState(normalizeTimeForInput(initialEndTime));
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [customColor, setCustomColor] = useState<string | null>(null);
  const [showColorWheel, setShowColorWheel] = useState(false);

  const [recurrence, setRecurrence] = useState<RecurrenceRule | null>(null);
  const [showRecurrence, setShowRecurrence] = useState(focusRecurrenceInitially);
  const [scope, setScope] = useState<'single' | 'series'>('series');

  const [subEvents, setSubEvents] = useState<SubEventDraft[]>([]);
  const [todos, setTodos] = useState<EventTodoDraft[]>([]);
  const [attachments, setAttachments] = useState<EventAttachmentDraft[]>([]);

  const [newTodoTitle, setNewTodoTitle] = useState('');
  const [newTodoSubKey, setNewTodoSubKey] = useState<string>('');
  const [newTodoSingleOnly, setNewTodoSingleOnly] = useState<boolean>(false);

  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkSubKey, setLinkSubKey] = useState<string>('');
  const [fileSubKey, setFileSubKey] = useState<string>('');

  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const recurrenceSectionRef = useRef<HTMLDivElement | null>(null);
  const savedEventIdRef = useRef<string | undefined>(undefined);
  const lastSavedSnapshotRef = useRef<string>('');
  const hydratedRef = useRef<boolean>(false);
  const wasOpenRef = useRef<boolean>(false);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const debounceTimerRef = useRef<number | null>(null);

  const buildSnapshot = useCallback(
    (vals: {
      title: string;
      dateStr: string;
      startTime: string;
      endTime: string;
      categoryId: string | null;
      customColor: string | null;
      recurrence: RecurrenceRule | null;
      scope: 'single' | 'series';
      subEvents: SubEventDraft[];
      todos: EventTodoDraft[];
      attachments: EventAttachmentDraft[];
    }) =>
      JSON.stringify({
        title: vals.title,
        dateStr: vals.dateStr,
        startTime: vals.startTime,
        endTime: vals.endTime,
        categoryId: vals.categoryId,
        customColor: vals.customColor,
        recurrence: vals.recurrence,
        scope: vals.scope,
        subEvents: vals.subEvents.map((s) => ({
          tempKey: s.tempKey,
          title: s.title,
          start_time: s.start_time,
          end_time: s.end_time,
        })),
        todos: vals.todos.map((t) => ({
          title: t.title,
          subEventKey: t.subEventKey,
          due_date: t.due_date ?? null,
          recurrence_rule: t.recurrence_rule,
        })),
        attachments: vals.attachments.map((a) => ({
          type: a.type,
          title: a.title,
          url: a.url,
          storage_path: a.storage_path,
          subEventKey: a.subEventKey,
          pendingName: a.pendingFile?.name || null,
          pendingSize: a.pendingFile?.size || null,
        })),
      }),
    []
  );

  // Hydrate ONLY when modal transitions from closed -> open (prevents auto-save refreshes from resetting UI state!)
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      hydratedRef.current = false;
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      return;
    }

    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setErrorMsg(null);
    setSaveStatus('idle');
    setNewTodoTitle('');
    setNewTodoSubKey('');
    setNewTodoSingleOnly(false);
    setLinkTitle('');
    setLinkUrl('');

    if (editingOccurrence) {
      const initSub = editingOccurrence.subEvents.map((se) => ({
        id: se.id,
        tempKey: se.id,
        title: se.title,
        start_time: se.start_time || '',
        end_time: se.end_time || '',
      }));
      const initTodos = editingOccurrence.todos.map((t) => ({
        id: t.id,
        title: t.title,
        subEventKey: t.sub_event_id,
        due_date: t.due_date ?? null,
        recurrence_rule: t.recurrence_rule,
      }));
      const initAtts = editingOccurrence.attachments.map((a) => ({
        id: a.id,
        type: a.type,
        title: a.title,
        url: a.url,
        storage_path: a.storage_path,
        mime_type: a.mime_type,
        file_size: a.file_size,
        subEventKey: a.sub_event_id,
      }));

      const normStart = normalizeTimeForInput(
        minutesToTimeStr(editingOccurrence.startMinutes)
      );
      const normEnd = normalizeTimeForInput(
        minutesToTimeStr(editingOccurrence.endMinutes)
      );

      savedEventIdRef.current = editingOccurrence.event.id;
      setTitle(editingOccurrence.title);
      setDateStr(editingOccurrence.displayDate);
      setStartTime(normStart);
      setEndTime(normEnd);
      setCategoryId(editingOccurrence.event.category_id);
      setCustomColor(editingOccurrence.event.custom_color);
      setShowColorWheel(Boolean(editingOccurrence.event.custom_color));
      setRecurrence(editingOccurrence.event.recurrence_rule);
      setShowRecurrence(
        focusRecurrenceInitially || Boolean(editingOccurrence.event.recurrence_rule)
      );
      setScope('series');
      setSubEvents(initSub);
      setTodos(initTodos);
      setAttachments(initAtts);

      lastSavedSnapshotRef.current = buildSnapshot({
        title: editingOccurrence.title,
        dateStr: editingOccurrence.displayDate,
        startTime: normStart,
        endTime: normEnd,
        categoryId: editingOccurrence.event.category_id,
        customColor: editingOccurrence.event.custom_color,
        recurrence: editingOccurrence.event.recurrence_rule,
        scope: 'series',
        subEvents: initSub,
        todos: initTodos,
        attachments: initAtts,
      });
    } else {
      const defaultCatId = categories[0]?.id ?? null;
      const normStart = normalizeTimeForInput(initialStartTime);
      const normEnd = normalizeTimeForInput(initialEndTime);

      savedEventIdRef.current = undefined;
      setTitle('');
      setDateStr(initialDate);
      setStartTime(normStart);
      setEndTime(normEnd);
      setCategoryId(defaultCatId);
      setCustomColor(null);
      setShowColorWheel(false);
      setRecurrence(null);
      setShowRecurrence(focusRecurrenceInitially);
      setScope('series');
      setSubEvents([]);
      setTodos([]);
      setAttachments([]);

      lastSavedSnapshotRef.current = buildSnapshot({
        title: '',
        dateStr: initialDate,
        startTime: normStart,
        endTime: normEnd,
        categoryId: defaultCatId,
        customColor: null,
        recurrence: null,
        scope: 'series',
        subEvents: [],
        todos: [],
        attachments: [],
      });
    }

    hydratedRef.current = true;
  }, [
    isOpen,
    editingOccurrence,
    initialDate,
    initialStartTime,
    initialEndTime,
    categories,
    focusRecurrenceInitially,
    buildSnapshot,
  ]);

  useEffect(() => {
    if (isOpen && focusRecurrenceInitially) {
      setTimeout(() => {
        recurrenceSectionRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
      }, 60);
    }
  }, [isOpen, focusRecurrenceInitially]);

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot({
        title,
        dateStr,
        startTime,
        endTime,
        categoryId,
        customColor,
        recurrence,
        scope,
        subEvents,
        todos,
        attachments,
      }),
    [
      buildSnapshot,
      title,
      dateStr,
      startTime,
      endTime,
      categoryId,
      customColor,
      recurrence,
      scope,
      subEvents,
      todos,
      attachments,
    ]
  );

  // Check if the form is completely empty (if completely empty, do not persist)
  const hasAnyContent = useMemo(() => {
    if (title.trim().length > 0) return true;
    if (subEvents.some((s) => s.title.trim().length > 0)) return true;
    if (todos.some((t) => t.title.trim().length > 0)) return true;
    if (attachments.length > 0) return true;
    return false;
  }, [title, subEvents, todos, attachments]);

  const persistNow = useCallback(async () => {
    if (!hydratedRef.current) return;
    if (!hasAnyContent) return;
    if (currentSnapshot === lastSavedSnapshotRef.current) return;
    if (!startTime || !endTime || endTime <= startTime) {
      setErrorMsg('Die Endzeit muss nach der Startzeit liegen.');
      return;
    }

    const effectiveTitle = title.trim();
    if (!effectiveTitle) {
      return;
    }

    const snapshotAtStart = currentSnapshot;
    const payload: SaveEventPayload = {
      eventId: savedEventIdRef.current,
      occurrenceDate: editingOccurrence?.originalDate,
      scope: editingOccurrence?.isRecurring ? scope : 'series',
      title: effectiveTitle,
      category_id: categoryId,
      custom_color: customColor,
      start_at: dateAndTimeToIso(dateStr, startTime),
      end_at: dateAndTimeToIso(dateStr, endTime),
      recurrence_rule: recurrence,
      subEvents,
      todos,
      attachments,
    };

    const run = saveChainRef.current.then(async () => {
      setSaveStatus('saving');
      setErrorMsg(null);
      try {
        const res = await onSave(payload);
        if (res) {
          savedEventIdRef.current = res.eventId;
          setSubEvents((prev) =>
            prev.map((se) => {
              const assigned = res.subEventIds[se.tempKey];
              return assigned && !se.id ? {...se, id: assigned} : se;
            })
          );
          setTodos((prev) =>
            prev.map((td, idx) => {
              const assigned = res.todoIds[idx];
              return assigned && !td.id ? {...td, id: assigned} : td;
            })
          );
          setAttachments((prev) =>
            prev.map((att, idx) => {
              const assigned = res.attachmentIds[idx];
              if (assigned && (!att.id || att.pendingFile)) {
                return {...att, id: assigned, pendingFile: undefined};
              }
              return att;
            })
          );
        }
        lastSavedSnapshotRef.current = snapshotAtStart;
        setSaveStatus('saved');
      } catch (err) {
        setSaveStatus('error');
        setErrorMsg(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
      }
    });

    saveChainRef.current = run;
    await run;
  }, [
    hasAnyContent,
    currentSnapshot,
    endTime,
    startTime,
    title,
    editingOccurrence,
    scope,
    categoryId,
    customColor,
    dateStr,
    recurrence,
    subEvents,
    todos,
    attachments,
    onSave,
  ]);

  // Debounced auto-save whenever any field changes
  useEffect(() => {
    if (!isOpen || !hydratedRef.current) return;
    if (currentSnapshot === lastSavedSnapshotRef.current) return;

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      void persistNow();
    }, 450);

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [isOpen, currentSnapshot, persistNow]);

  const handleClose = useCallback(async () => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (
      hydratedRef.current &&
      !title.trim() &&
      (subEvents.some((s) => s.title.trim()) ||
        todos.some((t) => t.title.trim()) ||
        attachments.length > 0) &&
      startTime &&
      endTime &&
      endTime > startTime
    ) {
      const payload: SaveEventPayload = {
        eventId: savedEventIdRef.current,
        occurrenceDate: editingOccurrence?.originalDate,
        scope: editingOccurrence?.isRecurring ? scope : 'series',
        title: 'Neuer Termin',
        category_id: categoryId,
        custom_color: customColor,
        start_at: dateAndTimeToIso(dateStr, startTime),
        end_at: dateAndTimeToIso(dateStr, endTime),
        recurrence_rule: recurrence,
        subEvents,
        todos,
        attachments,
      };
      try {
        await onSave(payload);
      } catch {
        // Ignore on close
      }
    } else {
      await persistNow();
    }
    onClose();
  }, [
    title,
    subEvents,
    todos,
    attachments,
    endTime,
    startTime,
    editingOccurrence,
    scope,
    categoryId,
    customColor,
    dateStr,
    recurrence,
    onSave,
    persistNow,
    onClose,
  ]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  const activeColorHex = useMemo(() => {
    if (customColor) return customColor;
    const cat = categories.find((c) => c.id === categoryId);
    return cat?.color || '#2563EB';
  }, [customColor, categoryId, categories]);

  const theme = computeEventTheme(activeColorHex);
  const defaultWeekday = parseLocalDate(dateStr || initialDate).getDay();

  if (!isOpen) return null;

  const handleAddSubEvent = () => {
    setSubEvents((prev) => [
      ...prev,
      {
        tempKey: `new-sub-${crypto.randomUUID()}`,
        title: '',
        start_time: '',
        end_time: '',
      },
    ]);
  };

  const handleAddTodo = () => {
    if (!newTodoTitle.trim()) return;
    setTodos((prev) => [
      ...prev,
      {
        title: newTodoTitle.trim(),
        subEventKey: newTodoSubKey || null,
        due_date: recurrence && newTodoSingleOnly ? dateStr : null,
        recurrence_rule: null,
      },
    ]);
    setNewTodoTitle('');
  };

  const handleAddLink = () => {
    const safeUrl = sanitizeExternalUrl(linkUrl);
    if (!safeUrl) {
      setErrorMsg('Bitte eine gültige Web-URL (http:// oder https://) eingeben.');
      return;
    }
    setErrorMsg(null);
    setAttachments((prev) => [
      ...prev,
      {
        type: 'link',
        title: linkTitle.trim() || safeUrl,
        url: safeUrl,
        storage_path: null,
        mime_type: null,
        file_size: null,
        subEventKey: linkSubKey || null,
      },
    ]);
    setLinkTitle('');
    setLinkUrl('');
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const maxBytes = 25 * 1024 * 1024;
    for (const file of files) {
      if (file.size > maxBytes) {
        setErrorMsg(`Datei "${file.name}" überschreitet das Limit von 25 MB.`);
        continue;
      }
      setAttachments((prev) => [
        ...prev,
        {
          type: 'file',
          title: file.name,
          url: null,
          storage_path: null,
          mime_type: file.type,
          file_size: file.size,
          pendingFile: file,
          subEventKey: fileSubKey || null,
        },
      ]);
    }
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-6"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) void handleClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-5 py-4"
          style={{backgroundColor: theme.lightBg}}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="h-4 w-4 rounded border"
              style={{backgroundColor: theme.surfaceBg, borderColor: theme.surfaceBorder}}
            />
            <h2 className="text-base font-bold text-slate-900">
              {editingOccurrence || savedEventIdRef.current
                ? 'Termin bearbeiten'
                : 'Neuer Termin'}
            </h2>
            {saveStatus === 'saving' && (
              <span className="text-xs text-slate-500">· Speichert…</span>
            )}
            {saveStatus === 'saved' && (
              <span className="text-xs text-slate-500">· Gespeichert</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleClose()}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white/80 hover:text-slate-900"
            aria-label="Schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          {/* Recurring Scope Switcher */}
          {editingOccurrence?.isRecurring && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
              <div className="mb-1.5 text-xs font-semibold text-blue-950">
                Wiederkehrender Termin — Was möchtest du ändern?
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setScope('single')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    scope === 'single'
                      ? 'bg-blue-600 text-white'
                      : 'border border-blue-200 bg-white text-slate-700'
                  }`}
                >
                  Nur diesen Termin ({dateStr})
                </button>
                <button
                  type="button"
                  onClick={() => setScope('series')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    scope === 'series'
                      ? 'bg-blue-600 text-white'
                      : 'border border-blue-200 bg-white text-slate-700'
                  }`}
                >
                  Alle Termine der Serie
                </button>
              </div>
            </div>
          )}

          {/* Title + Date & Minute-Precise Time */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Titel</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="z. B. Vorlesung Mathematik, Fokus-Block..."
                autoFocus
                className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Datum</label>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="font-mono-tabular mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Start</label>
                <input
                  type="time"
                  step={60}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="font-mono-tabular mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Ende</label>
                <input
                  type="time"
                  step={60}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="font-mono-tabular mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Categories First + Ad-hoc Color Wheel */}
          {(!editingOccurrence?.isRecurring || scope === 'series') && (
            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Kategorie &amp; Farbe
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (!showColorWheel && !customColor) {
                      setCustomColor(activeColorHex);
                    }
                    setShowColorWheel((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span>{showColorWheel ? 'Farbenrad ausblenden' : 'Farbenrad (Einzelfarbe)'}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const selected = categoryId === cat.id && !customColor;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setCategoryId(cat.id);
                        setCustomColor(null);
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full border border-black/10"
                        style={{backgroundColor: cat.color}}
                      />
                      <span>{cat.name}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    setCategoryId(null);
                    setCustomColor(activeColorHex);
                    setShowColorWheel(true);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    customColor
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full border border-white/40"
                    style={{backgroundColor: customColor || activeColorHex}}
                  />
                  <span>Individuelle Farbe</span>
                </button>
              </div>

              {showColorWheel && (
                <div className="mt-2 flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:justify-around">
                  <ColorWheel
                    value={customColor || activeColorHex}
                    onChange={(hex) => setCustomColor(hex)}
                    size={148}
                  />
                  <div className="mt-3 space-y-2 sm:mt-0">
                    <div className="text-xs font-medium text-slate-600">
                      Vorschau To-Do-Schattierung
                    </div>
                    <div
                      className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
                      style={{
                        backgroundColor: theme.surfaceBg,
                        borderColor: theme.surfaceBorder,
                        color: theme.surfaceText,
                      }}
                    >
                      Terminblock
                    </div>
                    <div
                      className="rounded-lg border px-3 py-1.5 text-xs font-medium"
                      style={{
                        backgroundColor: theme.lightBg,
                        borderColor: theme.lightBorder,
                        color: theme.lightText,
                      }}
                    >
                      To-Do / Anhang
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Recurrence */}
          {(!editingOccurrence?.isRecurring || scope === 'series') && (
            <div ref={recurrenceSectionRef} className="space-y-2 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Repeat className="h-3.5 w-3.5" />
                  <span>Wiederholung</span>
                  <span className="font-normal text-slate-400">
                    · {formatRecurrenceSummary(recurrence)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowRecurrence((v) => !v)}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  {showRecurrence ? 'Zuklappen' : 'Einstellen'}
                </button>
              </div>
              {showRecurrence && (
                <RecurrenceEditor
                  value={recurrence}
                  onChange={setRecurrence}
                  defaultWeekday={defaultWeekday}
                />
              )}
            </div>
          )}

          {/* Sub-Events, Todos & Attachments */}
          {(!editingOccurrence?.isRecurring || scope === 'series') && (
            <>
              {/* Unterbereiche */}
              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Unterbereiche / Untertermine ({subEvents.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddSubEvent}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Unterbereich</span>
                  </button>
                </div>

                {subEvents.map((se, idx) => (
                  <div
                    key={se.tempKey}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-[1fr_92px_92px_auto]"
                  >
                    <input
                      type="text"
                      value={se.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSubEvents((prev) =>
                          prev.map((item, i) => (i === idx ? {...item, title: val} : item))
                        );
                      }}
                      placeholder="Titel des Unterbereichs"
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                    />
                    <input
                      type="time"
                      value={se.start_time}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSubEvents((prev) =>
                          prev.map((item, i) =>
                            i === idx ? {...item, start_time: val} : item
                          )
                        );
                      }}
                      className="font-mono-tabular rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none"
                      aria-label="Start Unterbereich"
                    />
                    <input
                      type="time"
                      value={se.end_time}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSubEvents((prev) =>
                          prev.map((item, i) =>
                            i === idx ? {...item, end_time: val} : item
                          )
                        );
                      }}
                      className="font-mono-tabular rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none"
                      aria-label="Ende Unterbereich"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const removedKey = se.tempKey;
                        setSubEvents((prev) => prev.filter((_, i) => i !== idx));
                        setTodos((prev) =>
                          prev.map((t) =>
                            t.subEventKey === removedKey ? {...t, subEventKey: null} : t
                          )
                        );
                        setAttachments((prev) =>
                          prev.map((a) =>
                            a.subEventKey === removedKey ? {...a, subEventKey: null} : a
                          )
                        );
                      }}
                      className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Event & Sub-Event Todos (Wiederholend vs Einmalig only when event repeats) */}
              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <span className="block text-xs font-semibold text-slate-700">
                  To-Dos für diesen Termin / Untertermine ({todos.length})
                </span>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newTodoTitle}
                    onChange={(e) => setNewTodoTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTodo();
                      }
                    }}
                    placeholder="Neues To-Do..."
                    className="min-w-[180px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
                  />
                  {subEvents.length > 0 && (
                    <select
                      value={newTodoSubKey}
                      onChange={(e) => setNewTodoSubKey(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none"
                    >
                      <option value="">Haupttermin</option>
                      {subEvents.map((se) => (
                        <option key={se.tempKey} value={se.tempKey}>
                          Unterbereich: {se.title || 'Ohne Titel'}
                        </option>
                      ))}
                    </select>
                  )}
                  {recurrence && (
                    <button
                      type="button"
                      onClick={() => setNewTodoSingleOnly((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors ${
                        !newTodoSingleOnly
                          ? 'border-blue-200 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                      title="Wiederholend (bei jedem Termin der Serie) oder Einmalig (nur an diesem Datum)"
                    >
                      <Repeat className="h-3.5 w-3.5" />
                      <span>{newTodoSingleOnly ? 'Einmalig' : 'Wiederholend'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddTodo}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>To-Do</span>
                  </button>
                </div>

                {todos.length > 0 && (
                  <div className="space-y-2">
                    {todos.map((td, idx) => {
                      const isSingleOnly = Boolean(recurrence && td.due_date);
                      return (
                        <div
                          key={td.id || `td-${idx}`}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={td.title}
                              onChange={(e) => {
                                const v = e.target.value;
                                setTodos((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? {...item, title: v} : item
                                  )
                                );
                              }}
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                            />
                            {subEvents.length > 0 && (
                              <select
                                value={td.subEventKey || ''}
                                onChange={(e) => {
                                  const v = e.target.value || null;
                                  setTodos((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? {...item, subEventKey: v} : item
                                    )
                                  );
                                }}
                                className="max-w-[150px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none"
                              >
                                <option value="">Haupttermin</option>
                                {subEvents.map((se) => (
                                  <option key={se.tempKey} value={se.tempKey}>
                                    {se.title || 'Unterbereich'}
                                  </option>
                                ))}
                              </select>
                            )}
                            {recurrence && (
                              <button
                                type="button"
                                onClick={() =>
                                  setTodos((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            due_date: item.due_date ? null : dateStr,
                                            recurrence_rule: null,
                                          }
                                        : item
                                    )
                                  )
                                }
                                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                  !isSingleOnly
                                    ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                }`}
                                title={
                                  !isSingleOnly
                                    ? 'Erscheint bei jeder Wiederholung dieses Termins'
                                    : `Erscheint einmalig nur am ${dateStr}`
                                }
                              >
                                <Repeat className="h-3 w-3" />
                                <span>{isSingleOnly ? 'Einmalig' : 'Wiederholend'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setTodos((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Attachments (Links & Private Documents) */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <span className="block text-xs font-semibold text-slate-700">
                  Anhänge (Links &amp; Dokumente, {attachments.length})
                </span>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input
                    type="text"
                    value={linkTitle}
                    onChange={(e) => setLinkTitle(e.target.value)}
                    placeholder="Link-Titel (optional)"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
                  />
                  <input
                    type="url"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://..."
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddLink}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Link</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {subEvents.length > 0 && (
                    <select
                      value={linkSubKey}
                      onChange={(e) => {
                        setLinkSubKey(e.target.value);
                        setFileSubKey(e.target.value);
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                    >
                      <option value="">Anhang für Haupttermin</option>
                      {subEvents.map((se) => (
                        <option key={se.tempKey} value={se.tempKey}>
                          Anhang für: {se.title || 'Unterbereich'}
                        </option>
                      ))}
                    </select>
                  )}
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Dokument / Bild hochladen (max. 25 MB)</span>
                    <input
                      type="file"
                      multiple
                      onChange={handleFilePick}
                      className="hidden"
                    />
                  </label>
                </div>

                {attachments.length > 0 && (
                  <ul className="space-y-1.5">
                    {attachments.map((att, idx) => {
                      const sub = att.subEventKey
                        ? subEvents.find((s) => s.tempKey === att.subEventKey)
                        : null;
                      const canOpenSaved = Boolean(
                        onOpenAttachment &&
                          att.id &&
                          savedEventIdRef.current &&
                          (att.url || att.storage_path)
                      );
                      return (
                        <li
                          key={att.id || `att-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {att.type === 'link' ? (
                              <Link2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                            ) : (
                              <FileText className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                            )}
                            {canOpenSaved ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenAttachment?.({
                                    id: att.id!,
                                    user_id: '',
                                    event_id: savedEventIdRef.current!,
                                    sub_event_id: null,
                                    type: att.type,
                                    title: att.title,
                                    url: att.url,
                                    storage_path: att.storage_path,
                                    mime_type: att.mime_type,
                                    file_size: att.file_size,
                                    sort_order: idx,
                                    created_at: '',
                                  })
                                }
                                className="truncate font-medium text-slate-800 underline-offset-2 hover:underline"
                              >
                                {att.title}
                              </button>
                            ) : (
                              <span className="truncate font-medium text-slate-800">
                                {att.title}
                              </span>
                            )}
                            {sub && (
                              <span className="truncate text-[11px] text-slate-400">
                                · {sub.title}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}

          {/* Footer Actions (Auto-save active — no Save button) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            {editingOccurrence ? (
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await onDelete(
                      editingOccurrence,
                      editingOccurrence.isRecurring ? scope : 'series'
                    );
                    onClose();
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {editingOccurrence.isRecurring && scope === 'single'
                    ? 'Nur diesen Termin löschen'
                    : 'Termin löschen'}
                </span>
              </button>
            ) : (
              <span className="text-xs text-slate-400">
                {hasAnyContent
                  ? title.trim()
                    ? 'Änderungen werden automatisch gespeichert'
                    : 'Titel ergänzen zum Speichern'
                  : 'Leere Termine werden nicht gespeichert'}
              </span>
            )}

            <button
              type="button"
              onClick={() => void handleClose()}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Schließen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
