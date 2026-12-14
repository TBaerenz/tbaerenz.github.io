import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  CheckSquare,
  GripHorizontal,
  ListChecks,
  Plus,
  Settings,
  WifiOff,
  X,
} from 'lucide-react';
import {useDraggableFloating} from './hooks/useDraggableFloating';
import {
  AttachmentPreviewModal,
  isImageAttachment,
} from './components/AttachmentPreviewModal';
import {AttachmentsModal} from './components/AttachmentsModal';
import {AuthGate} from './components/AuthGate';
import {DayView} from './components/DayView';
import {DeleteChoiceModal} from './components/DeleteChoiceModal';
import {EventRecurrenceModal} from './components/EventRecurrenceModal';
import {ListsView} from './components/ListsView';
import {PWAInstallButton} from './components/PWAInstallButton';
import {QuickCreateEventModal} from './components/QuickCreateEventModal';
import {RecurrenceEditor} from './components/RecurrenceEditor';
import {SeriesScopeModal} from './components/SeriesScopeModal';
import {SettingsView} from './components/SettingsView';
import {TodoListView} from './components/TodoListView';
import {WeekView} from './components/WeekView';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {usePlannerData} from './hooks/usePlannerData';
import type {
  AttachmentItem,
  CalendarEvent,
  EventOccurrence,
  RecurrenceRule,
  TodoItem,
  ViewMode,
} from './types/planner';
import {getWeekDates, parseLocalDate, toLocalDateStr} from './utils/date';
import {expandEventsForDates} from './utils/recurrence';

const LAST_VIEW_STATE_KEY = 'kalendertodo-last-view-state';

interface NavSnapshot {
  viewMode: ViewMode;
  selectedDate: string;
  focusedOccurrenceKey: string | null;
}

function readSavedViewState(): NavSnapshot {
  const defaultView: ViewMode =
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'day' : 'week';
  const defaultDate = toLocalDateStr(new Date());
  try {
    const raw = localStorage.getItem(LAST_VIEW_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NavSnapshot>;
      const validViews: ViewMode[] = ['week', 'day', 'list', 'lists', 'settings'];
      const viewMode =
        parsed.viewMode && validViews.includes(parsed.viewMode)
          ? parsed.viewMode
          : defaultView;
      const selectedDate =
        typeof parsed.selectedDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(parsed.selectedDate)
          ? parsed.selectedDate
          : defaultDate;
      const focusedOccurrenceKey =
        typeof parsed.focusedOccurrenceKey === 'string'
          ? parsed.focusedOccurrenceKey
          : null;
      return {viewMode, selectedDate, focusedOccurrenceKey};
    }
  } catch {
    // ignore
  }
  return {
    viewMode: defaultView,
    selectedDate: defaultDate,
    focusedOccurrenceKey: null,
  };
}

export default function App() {
  const planner = usePlannerData();
  const isOnline = useOnlineStatus();

  const initialNavRef = useRef<NavSnapshot | null>(null);
  if (!initialNavRef.current) {
    initialNavRef.current = readSavedViewState();
  }

  const [viewMode, setViewMode] = useState<ViewMode>(initialNavRef.current.viewMode);
  const [selectedDate, setSelectedDate] = useState<string>(
    initialNavRef.current.selectedDate
  );
  const [focusedOccurrenceKey, setFocusedOccurrenceKey] = useState<string | null>(
    initialNavRef.current.focusedOccurrenceKey
  );
  const [highlightedLooseTodoId, setHighlightedLooseTodoId] = useState<string | null>(
    null
  );
  const [showLeaveWarning, setShowLeaveWarning] = useState(false);

  const sessionIdRef = useRef<string>(
    `kt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  );
  const historyInitializedRef = useRef(false);
  const ignoreNextPopRef = useRef(false);
  const allowLeaveRef = useRef(false);
  const latestSnapshotRef = useRef<NavSnapshot>({
    viewMode,
    selectedDate,
    focusedOccurrenceKey,
  });
  latestSnapshotRef.current = {viewMode, selectedDate, focusedOccurrenceKey};

  // Quick-create event modal & attachments modal state (EventModal dissolved)
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDate, setModalDate] = useState<string>(selectedDate);
  const [modalStartTime, setModalStartTime] = useState<string>('09:00');
  const [modalEndTime, setModalEndTime] = useState<string>('10:00');
  const [attachmentsOccKey, setAttachmentsOccKey] = useState<string | null>(null);
  const [recurrenceModalOcc, setRecurrenceModalOcc] =
    useState<EventOccurrence | null>(null);
  const [deleteModalOcc, setDeleteModalOcc] = useState<EventOccurrence | null>(
    null
  );

  // Pending Drag/Resize or Title confirmation for recurring events
  const [pendingMove, setPendingMove] = useState<{
    event: CalendarEvent;
    originalDate: string;
    newStartIso: string;
    newEndIso: string;
  } | null>(null);
  const [pendingTitleEdit, setPendingTitleEdit] = useState<{
    occ: EventOccurrence;
    title: string;
  } | null>(null);

  // Loose Todo Recurrence Modal state
  const [editingLooseTodo, setEditingLooseTodo] = useState<TodoItem | null>(null);
  const [looseTodoRule, setLooseTodoRule] = useState<RecurrenceRule | null>(null);

  // Image Attachment Preview Modal state
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentItem | null>(
    null
  );

  const looseRecurrenceModalDrag = useDraggableFloating(editingLooseTodo?.id ?? null);
  const leaveWarningModalDrag = useDraggableFloating(showLeaveWarning);

  const handleOpenAttachment = (att: AttachmentItem) => {
    if (isImageAttachment(att)) {
      setPreviewAttachment(att);
    } else {
      void planner.openAttachment(att);
    }
  };

  const isAuthenticated = Boolean(planner.isConfigured && planner.user);

  const upgradeRootSentinelIfNeeded = useCallback(() => {
    const sid = sessionIdRef.current;
    const st = window.history.state as {
      appRootBeforeGesture?: boolean;
      sessionId?: string;
    } | null;
    if (st?.appRootBeforeGesture && st?.sessionId === sid) {
      window.history.replaceState(
        {appSentinel: true, sessionId: sid},
        '',
        window.location.href
      );
      window.history.pushState(
        {appNav: true, sessionId: sid, snapshot: latestSnapshotRef.current},
        '',
        window.location.href
      );
    }
  }, []);

  const navigateTo = useCallback(
    (patch: Partial<NavSnapshot>) => {
      const prev = latestSnapshotRef.current;
      const next: NavSnapshot = {
        viewMode: patch.viewMode ?? prev.viewMode,
        selectedDate: patch.selectedDate ?? prev.selectedDate,
        focusedOccurrenceKey:
          patch.focusedOccurrenceKey !== undefined
            ? patch.focusedOccurrenceKey
            : prev.focusedOccurrenceKey,
      };
      setViewMode(next.viewMode);
      setSelectedDate(next.selectedDate);
      setFocusedOccurrenceKey(next.focusedOccurrenceKey);
      latestSnapshotRef.current = next;

      if (next.viewMode !== prev.viewMode || next.selectedDate !== prev.selectedDate) {
        upgradeRootSentinelIfNeeded();
        window.history.pushState(
          {appNav: true, sessionId: sessionIdRef.current, snapshot: next},
          '',
          window.location.href
        );
      }
    },
    [upgradeRootSentinelIfNeeded]
  );

  const handleFocusOccurrence = useCallback((nextKey: string | null) => {
    setFocusedOccurrenceKey(nextKey);
    const updated: NavSnapshot = {
      ...latestSnapshotRef.current,
      focusedOccurrenceKey: nextKey,
    };
    latestSnapshotRef.current = updated;
    const st = window.history.state as {
      appNav?: boolean;
      sessionId?: string;
    } | null;
    if (st?.appNav && st?.sessionId === sessionIdRef.current) {
      window.history.replaceState(
        {...st, snapshot: updated},
        '',
        window.location.href
      );
    }
  }, []);

  // Persist current view & date across reloads (mobile & desktop)
  useEffect(() => {
    try {
      localStorage.setItem(
        LAST_VIEW_STATE_KEY,
        JSON.stringify({viewMode, selectedDate, focusedOccurrenceKey})
      );
    } catch {
      // ignore
    }
  }, [viewMode, selectedDate, focusedOccurrenceKey]);

  // Intercept browser Back / Forward buttons and show leave warning at start of app history
  useEffect(() => {
    if (!isAuthenticated) {
      historyInitializedRef.current = false;
      return;
    }

    const sid = sessionIdRef.current;
    if (!historyInitializedRef.current) {
      historyInitializedRef.current = true;
      const ua = (
        navigator as Navigator & {userActivation?: {hasBeenActive?: boolean}}
      ).userActivation;
      if (ua?.hasBeenActive) {
        window.history.replaceState(
          {appSentinel: true, sessionId: sid},
          '',
          window.location.href
        );
        window.history.pushState(
          {appNav: true, sessionId: sid, snapshot: latestSnapshotRef.current},
          '',
          window.location.href
        );
      } else {
        window.history.replaceState(
          {
            appRootBeforeGesture: true,
            appNav: true,
            sessionId: sid,
            snapshot: latestSnapshotRef.current,
          },
          '',
          window.location.href
        );
      }
    }

    const onFirstGesture = () => {
      upgradeRootSentinelIfNeeded();
    };

    const onPopState = (e: PopStateEvent) => {
      if (allowLeaveRef.current) return;
      const st = e.state as {
        appSentinel?: boolean;
        appNav?: boolean;
        sessionId?: string;
        snapshot?: NavSnapshot;
      } | null;

      if (!st || st.sessionId !== sid || st.appSentinel) {
        if (st?.appSentinel && st?.sessionId === sid) {
          ignoreNextPopRef.current = true;
          window.history.forward();
          window.setTimeout(() => {
            ignoreNextPopRef.current = false;
          }, 150);
        } else {
          window.history.pushState(
            {appSentinel: true, sessionId: sid},
            '',
            window.location.href
          );
          window.history.pushState(
            {appNav: true, sessionId: sid, snapshot: latestSnapshotRef.current},
            '',
            window.location.href
          );
        }
        setShowLeaveWarning(true);
        return;
      }

      if (st.appNav && st.snapshot) {
        if (ignoreNextPopRef.current) {
          ignoreNextPopRef.current = false;
          return;
        }
        setShowLeaveWarning(false);
        latestSnapshotRef.current = st.snapshot;
        setViewMode(st.snapshot.viewMode);
        setSelectedDate(st.snapshot.selectedDate);
        setFocusedOccurrenceKey(st.snapshot.focusedOccurrenceKey ?? null);
      }
    };

    window.addEventListener('pointerdown', onFirstGesture, {capture: true, once: true});
    window.addEventListener('keydown', onFirstGesture, {capture: true, once: true});
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('keydown', onFirstGesture, true);
      window.removeEventListener('popstate', onPopState);
    };
  }, [isAuthenticated, upgradeRootSentinelIfNeeded]);

  useEffect(() => {
    if (!showLeaveWarning) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowLeaveWarning(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showLeaveWarning]);

  useEffect(() => {
    if (!modalOpen) {
      setModalDate(selectedDate);
    }
  }, [selectedDate, modalOpen]);

  useEffect(() => {
    if (!editingLooseTodo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingLooseTodo(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingLooseTodo]);

  const visibleDates = useMemo(() => {
    const week = getWeekDates(selectedDate);
    return week.includes(selectedDate) ? week : [...week, selectedDate];
  }, [selectedDate]);

  const occurrences = useMemo(
    () =>
      expandEventsForDates(
        planner.data.events,
        planner.data.exceptions,
        planner.data.categories,
        planner.data.subEvents,
        planner.data.todos,
        planner.data.attachments,
        visibleDates
      ),
    [planner.data, visibleDates]
  );

  const getOccurrencesForDate = useCallback(
    (dateStr: string) =>
      expandEventsForDates(
        planner.data.events,
        planner.data.exceptions,
        planner.data.categories,
        planner.data.subEvents,
        planner.data.todos,
        planner.data.attachments,
        [dateStr]
      )
        .filter((o) => o.displayDate === dateStr)
        .sort((a, b) => a.startMinutes - b.startMinutes),
    [planner.data]
  );

  const attachmentsModalOcc = useMemo(
    () =>
      attachmentsOccKey
        ? occurrences.find((o) => o.occurrenceKey === attachmentsOccKey) || null
        : null,
    [occurrences, attachmentsOccKey]
  );

  if (!planner.isConfigured || !planner.user) {
    return (
      <AuthGate
        isConfigured={planner.isConfigured}
        authLoading={planner.authLoading}
        authError={planner.authError}
        onSignInWithGoogle={planner.signInWithGoogle}
      />
    );
  }

  const openNewEventModal = (
    dateStr = selectedDate,
    startTime = '09:00',
    endTime = '10:00'
  ) => {
    setModalDate(dateStr);
    setModalStartTime(startTime);
    setModalEndTime(endTime);
    setModalOpen(true);
  };

  const handleUpdateEventDetails = async (
    occ: EventOccurrence,
    patch: {
      title?: string;
      category_id?: string | null;
      custom_color?: string | null;
    }
  ) => {
    if (occ.isRecurring && typeof patch.title === 'string') {
      setPendingTitleEdit({occ, title: patch.title});
      return;
    }
    await planner.updateEventDetails(occ.event, occ.originalDate, 'series', patch);
  };

  const handleMoveOrResize = (
    event: CalendarEvent,
    originalDate: string,
    newStartIso: string,
    newEndIso: string
  ) => {
    if (event.recurrence_rule) {
      setPendingMove({event, originalDate, newStartIso, newEndIso});
    } else {
      planner.moveOrResizeOccurrence(
        event,
        originalDate,
        newStartIso,
        newEndIso,
        'series'
      );
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900">
      {/* Top Bar Contract (3 zones: Brand — Nav Links — Primary CTA) */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:gap-8 lg:px-6">
        <button
          type="button"
          onClick={() =>
            navigateTo({viewMode: window.innerWidth < 768 ? 'day' : 'week'})
          }
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          KalenderToDo
        </button>

        <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
          {(
            [
              {key: 'week', label: 'Woche'},
              {key: 'day', label: 'Tag'},
              {key: 'list', label: 'To-Do-Liste'},
              {key: 'lists', label: 'Listen'},
              {key: 'settings', label: 'Einstellungen'},
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => navigateTo({viewMode: tab.key})}
              className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === tab.key
                  ? 'border-slate-900 font-semibold text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>
          <button
            type="button"
            onClick={() => openNewEventModal(selectedDate, '09:00', '10:00')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Termin</span>
          </button>
        </div>
      </header>

      {/* Error Banner if Supabase query fails */}
      {planner.dataError && (
        <div className="flex items-center justify-between border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          <span>Fehler beim Laden: {planner.dataError}</span>
          <button
            type="button"
            onClick={() => void planner.refreshAll()}
            className="font-semibold underline"
          >
            Erneut versuchen
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className="relative flex-1 overflow-hidden pb-14 md:pb-0">
        {planner.dataLoading && planner.data.events.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">
            Kalender wird geladen...
          </div>
        ) : (
          <>
            {viewMode === 'week' && (
              <WeekView
                selectedDate={selectedDate}
                onSelectDate={(dateStr) => navigateTo({selectedDate: dateStr})}
                occurrences={occurrences}
                categories={planner.data.categories}
                allTodos={planner.data.todos}
                completions={planner.data.completions}
                onOpenDay={(dateStr, focusKey) => {
                  setHighlightedLooseTodoId(null);
                  navigateTo({
                    viewMode: 'day',
                    selectedDate: dateStr,
                    focusedOccurrenceKey: focusKey || null,
                  });
                }}
                onSwitchView={(nextView) => navigateTo({viewMode: nextView})}
                onCreateNewEvent={() => openNewEventModal(selectedDate, '09:00', '10:00')}
                onCreateEventAt={openNewEventModal}
                onUpdateEventDetails={handleUpdateEventDetails}
                onOpenEventAttachments={(occ) => setAttachmentsOccKey(occ.occurrenceKey)}
                onOpenEventRecurrence={setRecurrenceModalOcc}
                onRequestDeleteEvent={setDeleteModalOcc}
                onCreateSubEvent={planner.createSubEvent}
                onMoveOrResize={handleMoveOrResize}
                onToggleTodo={planner.toggleTodoCompletion}
                onQuickAddLooseTodo={(title, d) => planner.createLooseTodo(title, d)}
                onCreateEventTodo={planner.createEventTodo}
                onReassignTodo={planner.reassignTodo}
                onUpdateTodoFields={planner.updateTodoFields}
                onDeleteTodo={planner.deleteTodo}
                onOpenLooseTodoRecurrence={(todo) => {
                  setEditingLooseTodo(todo);
                  setLooseTodoRule(todo.recurrence_rule);
                }}
                onOpenAttachment={handleOpenAttachment}
                getOccurrencesForDate={getOccurrencesForDate}
                darkMode={planner.darkMode}
              />
            )}

            {viewMode === 'day' && (
              <DayView
                selectedDate={selectedDate}
                onSelectDate={(dateStr) =>
                  navigateTo({selectedDate: dateStr, focusedOccurrenceKey: null})
                }
                focusedOccurrenceKey={focusedOccurrenceKey}
                onFocusOccurrence={handleFocusOccurrence}
                highlightedLooseTodoId={highlightedLooseTodoId}
                onClearHighlightedLooseTodo={() => setHighlightedLooseTodoId(null)}
                occurrences={occurrences}
                categories={planner.data.categories}
                allTodos={planner.data.todos}
                completions={planner.data.completions}
                onCreateEventAt={openNewEventModal}
                onUpdateEventDetails={handleUpdateEventDetails}
                onOpenEventAttachments={(occ) => setAttachmentsOccKey(occ.occurrenceKey)}
                onOpenEventRecurrence={setRecurrenceModalOcc}
                onRequestDeleteEvent={setDeleteModalOcc}
                onCreateSubEvent={planner.createSubEvent}
                onUpdateSubEvent={planner.updateSubEvent}
                onMoveOrResize={handleMoveOrResize}
                onToggleTodo={planner.toggleTodoCompletion}
                onQuickAddLooseTodo={(title, d) => planner.createLooseTodo(title, d)}
                onCreateEventTodo={planner.createEventTodo}
                onReassignTodo={planner.reassignTodo}
                onReorderEventTodos={planner.reorderEventTodos}
                onUpdateTodoFields={planner.updateTodoFields}
                onToggleTodoSubtask={planner.toggleTodoSubtask}
                onAddTodoSubtask={planner.addTodoSubtask}
                onDeleteTodoSubtask={planner.deleteTodoSubtask}
                onDeleteTodo={planner.deleteTodo}
                onOpenLooseTodoRecurrence={(todo) => {
                  setEditingLooseTodo(todo);
                  setLooseTodoRule(todo.recurrence_rule);
                }}
                onOpenAttachment={handleOpenAttachment}
                getOccurrencesForDate={getOccurrencesForDate}
                darkMode={planner.darkMode}
              />
            )}

            {viewMode === 'list' && (
              <TodoListView
                selectedDate={selectedDate}
                onSelectDate={(dateStr) => navigateTo({selectedDate: dateStr})}
                onOpenDay={(dateStr, focusKey, highlightTodoId) => {
                  setHighlightedLooseTodoId(highlightTodoId || null);
                  navigateTo({
                    viewMode: 'day',
                    selectedDate: dateStr,
                    focusedOccurrenceKey: focusKey || null,
                  });
                }}
                events={planner.data.events}
                exceptions={planner.data.exceptions}
                categories={planner.data.categories}
                subEvents={planner.data.subEvents}
                attachments={planner.data.attachments}
                allTodos={planner.data.todos}
                completions={planner.data.completions}
                onToggleTodo={planner.toggleTodoCompletion}
                onQuickAddLooseTodo={(title, d, priority, isStarred) =>
                  planner.createLooseTodo(title, d, null, priority ?? 1, [], Boolean(isStarred))
                }
                onUpdateTodoFields={planner.updateTodoFields}
                onToggleTodoSubtask={planner.toggleTodoSubtask}
                onAddTodoSubtask={planner.addTodoSubtask}
                onDeleteTodoSubtask={planner.deleteTodoSubtask}
                onDeleteTodo={planner.deleteTodo}
                onReassignTodo={planner.reassignTodo}
                onOpenLooseTodoRecurrence={(todo) => {
                  setEditingLooseTodo(todo);
                  setLooseTodoRule(todo.recurrence_rule);
                }}
              />
            )}

            {viewMode === 'lists' && (
              <ListsView
                lists={planner.data.customLists}
                items={planner.data.customListItems}
                schemaNeedsMigration={planner.schemaNeedsMigration}
                onCreateList={planner.createCustomList}
                onUpdateList={planner.updateCustomList}
                onDeleteList={planner.deleteCustomList}
                onCreateItem={planner.createCustomListItem}
                onUpdateItem={planner.updateCustomListItem}
                onDeleteItem={planner.deleteCustomListItem}
                onReorderItems={planner.reorderCustomListItems}
              />
            )}

            {viewMode === 'settings' && (
              <SettingsView
                userEmail={planner.user.email || ''}
                darkMode={planner.darkMode}
                onToggleDarkMode={planner.setDarkMode}
                categories={planner.data.categories}
                onCreateCategory={planner.createCategory}
                onUpdateCategory={planner.updateCategory}
                onDeleteCategory={planner.deleteCategory}
                onSignOut={planner.signOut}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Thumb Navigation (<= 15% sticky budget, 5 tabs) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 grid h-14 grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden">
        {(
          [
            {key: 'day', label: 'Tag', icon: CalendarDays},
            {key: 'week', label: 'Woche', icon: CalendarRange},
            {key: 'list', label: 'To-Dos', icon: CheckSquare},
            {key: 'lists', label: 'Listen', icon: ListChecks},
            {key: 'settings', label: 'Settings', icon: Settings},
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = viewMode === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigateTo({viewMode: item.key})}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-blue-600' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="fixed bottom-16 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg md:bottom-4">
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline-Modus — Zwischengespeicherte Ansicht</span>
        </div>
      )}

      {/* Lightweight New Event Modal */}
      <QuickCreateEventModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        categories={planner.data.categories}
        initialDate={modalDate}
        initialStartTime={modalStartTime}
        initialEndTime={modalEndTime}
        onCreate={planner.saveEvent}
      />

      {/* Event Attachments & Links Modal (triggered via Paperclip button) */}
      <AttachmentsModal
        occurrence={attachmentsModalOcc}
        onClose={() => setAttachmentsOccKey(null)}
        onOpenAttachment={handleOpenAttachment}
        onAddAttachment={planner.addEventAttachment}
        onDeleteAttachment={planner.deleteEventAttachment}
      />

      {/* Event Recurrence Modal */}
      <EventRecurrenceModal
        occurrence={recurrenceModalOcc}
        onClose={() => setRecurrenceModalOcc(null)}
        onSave={planner.updateEventRecurrence}
      />

      {/* Event Cancel / Delete Choice Modal */}
      <DeleteChoiceModal
        isOpen={deleteModalOcc !== null}
        itemTitle={deleteModalOcc?.title || ''}
        isRecurring={Boolean(deleteModalOcc?.isRecurring)}
        occurrenceDate={deleteModalOcc?.originalDate || ''}
        isCancelled={Boolean(deleteModalOcc?.isCancelled)}
        onCancel={() => setDeleteModalOcc(null)}
        onToggleCancel={async (scope) => {
          if (!deleteModalOcc) return;
          await planner.setEventCancelled(
            deleteModalOcc.event,
            deleteModalOcc.originalDate,
            scope,
            !deleteModalOcc.isCancelled
          );
          setDeleteModalOcc(null);
        }}
        onDeletePermanent={async (scope) => {
          if (!deleteModalOcc) return;
          await planner.deleteEvent(
            deleteModalOcc.event,
            deleteModalOcc.originalDate,
            scope
          );
          setDeleteModalOcc(null);
        }}
      />

      {/* Image Attachment Preview Modal */}
      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
        getSignedUrl={planner.getAttachmentSignedUrl}
        onDownload={planner.downloadAttachment}
      />

      {/* Recurring Move/Resize or Title Confirmation Modal */}
      <SeriesScopeModal
        isOpen={Boolean(pendingMove || pendingTitleEdit)}
        title={pendingMove?.event.title || pendingTitleEdit?.occ.title || ''}
        onCancel={() => {
          setPendingMove(null);
          setPendingTitleEdit(null);
        }}
        onChoose={async (scope) => {
          if (pendingMove) {
            await planner.moveOrResizeOccurrence(
              pendingMove.event,
              pendingMove.originalDate,
              pendingMove.newStartIso,
              pendingMove.newEndIso,
              scope
            );
            setPendingMove(null);
          } else if (pendingTitleEdit) {
            await planner.updateEventDetails(
              pendingTitleEdit.occ.event,
              pendingTitleEdit.occ.originalDate,
              scope,
              {title: pendingTitleEdit.title}
            );
            setPendingTitleEdit(null);
          }
        }}
      />

      {/* Loose Todo Recurrence Modal */}
      {editingLooseTodo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setEditingLooseTodo(null);
          }}
        >
          <div
            style={looseRecurrenceModalDrag.dragStyle}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              onPointerDown={looseRecurrenceModalDrag.onDragHandlePointerDown}
              className="mb-3 flex cursor-grab touch-none items-center justify-between select-none active:cursor-grabbing"
            >
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
                <span>Wiederholung: {editingLooseTodo.title}</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingLooseTodo(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <RecurrenceEditor
              value={looseTodoRule}
              onChange={(nextRule) => {
                setLooseTodoRule(nextRule);
                void planner.updateTodoRecurrence(editingLooseTodo.id, nextRule);
              }}
              defaultWeekday={parseLocalDate(
                editingLooseTodo.due_date || selectedDate
              ).getDay()}
            />
          </div>
        </div>
      )}

      {/* Browser Back Leave-Warning Modal */}
      {showLeaveWarning && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setShowLeaveWarning(false);
          }}
        >
          <div
            style={leaveWarningModalDrag.dragStyle}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              onPointerDown={leaveWarningModalDrag.onDragHandlePointerDown}
              className="flex cursor-grab touch-none items-start gap-3 select-none active:cursor-grabbing"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>Seite verlassen?</span>
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Es gibt keine vorherige Ansicht mehr im App-Verlauf. Wenn du weiter zurückgehst, verlässt du KalenderToDo.
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLeaveWarning(false)}
                className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Hier bleiben
              </button>
              <button
                type="button"
                onClick={() => {
                  allowLeaveRef.current = true;
                  setShowLeaveWarning(false);
                  window.history.go(-2);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Trotzdem verlassen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
