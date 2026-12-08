import React, {useEffect, useMemo, useState} from 'react';
import {
  CalendarDays,
  CalendarRange,
  CheckSquare,
  ListChecks,
  Plus,
  Settings,
  WifiOff,
  X,
} from 'lucide-react';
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

export default function App() {
  const planner = usePlannerData();
  const isOnline = useOnlineStatus();

  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'day' : 'week'
  );
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    toLocalDateStr(new Date())
  );
  const [focusedOccurrenceKey, setFocusedOccurrenceKey] = useState<string | null>(null);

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

  const handleOpenAttachment = (att: AttachmentItem) => {
    if (isImageAttachment(att)) {
      setPreviewAttachment(att);
    } else {
      void planner.openAttachment(att);
    }
  };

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
          onClick={() => setViewMode(window.innerWidth < 768 ? 'day' : 'week')}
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
              onClick={() => setViewMode(tab.key)}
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
                onSelectDate={setSelectedDate}
                occurrences={occurrences}
                categories={planner.data.categories}
                allTodos={planner.data.todos}
                completions={planner.data.completions}
                onOpenDay={(dateStr, focusKey) => {
                  setSelectedDate(dateStr);
                  setFocusedOccurrenceKey(focusKey || null);
                  setViewMode('day');
                }}
                onSwitchView={setViewMode}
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
                onOpenAttachment={handleOpenAttachment}
              />
            )}

            {viewMode === 'day' && (
              <DayView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                focusedOccurrenceKey={focusedOccurrenceKey}
                onFocusOccurrence={setFocusedOccurrenceKey}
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
              />
            )}

            {viewMode === 'list' && (
              <TodoListView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                onOpenDay={(dateStr, focusKey) => {
                  setSelectedDate(dateStr);
                  setFocusedOccurrenceKey(focusKey || null);
                  setViewMode('day');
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
              onClick={() => setViewMode(item.key)}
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
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Wiederholung: {editingLooseTodo.title}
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
              onChange={setLooseTodoRule}
              defaultWeekday={parseLocalDate(
                editingLooseTodo.due_date || selectedDate
              ).getDay()}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingLooseTodo(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={async () => {
                  await planner.updateTodoRecurrence(
                    editingLooseTodo.id,
                    looseTodoRule
                  );
                  setEditingLooseTodo(null);
                }}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Speichern
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
