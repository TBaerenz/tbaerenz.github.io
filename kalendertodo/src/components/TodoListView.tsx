import React, {useMemo, useState} from 'react';
import {Check, ChevronLeft, ChevronRight, Plus, Repeat, Trash2} from 'lucide-react';
import type {EventOccurrence, TodoCompletion, TodoItem} from '../types/planner';
import {addDays, formatGermanDateFull, toLocalDateStr} from '../utils/date';
import {getLooseTodosForDate, isTodoCompletedOnDate} from '../utils/recurrence';

interface TodoListViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  occurrences: EventOccurrence[];
  allTodos: TodoItem[];
  completions: TodoCompletion[];
  onToggleTodo: (todoId: string, dateStr: string) => void;
  onQuickAddLooseTodo: (title: string, dateStr: string) => Promise<void>;
  onDeleteLooseTodo: (todoId: string) => Promise<void>;
}

interface UnifiedTodoRow {
  todo: TodoItem;
  sourceLabel: string;
  subLabel: string | null;
  colorHex: string;
  isLoose: boolean;
}

export const TodoListView: React.FC<TodoListViewProps> = ({
  selectedDate,
  onSelectDate,
  occurrences,
  allTodos,
  completions,
  onToggleTodo,
  onQuickAddLooseTodo,
  onDeleteLooseTodo,
}) => {
  const todayStr = toLocalDateStr(new Date());
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all');
  const [quickTitle, setQuickTitle] = useState('');

  const rows = useMemo<UnifiedTodoRow[]>(() => {
    const list: UnifiedTodoRow[] = [];
    const dayOccs = occurrences
      .filter((o) => o.displayDate === selectedDate)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    for (const occ of dayOccs) {
      const subMap = new Map(occ.subEvents.map((s) => [s.id, s]));
      for (const t of occ.todos) {
        const sub = t.sub_event_id ? subMap.get(t.sub_event_id) : null;
        list.push({
          todo: t,
          sourceLabel: occ.title,
          subLabel: sub ? sub.title : null,
          colorHex: occ.colorHex,
          isLoose: false,
        });
      }
    }

    const loose = getLooseTodosForDate(allTodos, selectedDate);
    for (const t of loose) {
      list.push({
        todo: t,
        sourceLabel: 'Tages-To-Do',
        subLabel: null,
        colorHex: '#475569',
        isLoose: true,
      });
    }

    return list;
  }, [occurrences, allTodos, selectedDate]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      const done = isTodoCompletedOnDate(completions, row.todo.id, selectedDate);
      if (filter === 'open') return !done;
      if (filter === 'done') return done;
      return true;
    });
  }, [rows, completions, selectedDate, filter]);

  const doneCount = rows.filter((r) =>
    isTodoCompletedOnDate(completions, r.todo.id, selectedDate)
  ).length;

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50">
      <div className="mx-auto max-w-3xl px-4 py-6 pb-24 sm:px-6">
        {/* Date & Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectDate(addDays(selectedDate, -1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              aria-label="Vorheriger Tag"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSelectDate(todayStr)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Heute
            </button>
            <button
              type="button"
              onClick={() => onSelectDate(addDays(selectedDate, 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              aria-label="Nächster Tag"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                {key: 'all', label: 'Alle'},
                {key: 'open', label: 'Offen'},
                {key: 'done', label: 'Erledigt'},
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === item.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex items-baseline justify-between">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            {formatGermanDateFull(selectedDate)}
          </h2>
          <span className="font-mono-tabular text-xs font-medium text-slate-500">
            {doneCount} / {rows.length} erledigt
          </span>
        </div>

        {/* Quick Add */}
        <form
          className="mt-4 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!quickTitle.trim()) return;
            await onQuickAddLooseTodo(quickTitle.trim(), selectedDate);
            setQuickTitle('');
          }}
        >
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Neues Tages-To-Do eintragen..."
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Hinzufügen</span>
          </button>
        </form>

        {/* Checklist */}
        <div className="mt-5 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {filteredRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              {rows.length === 0
                ? 'Für diesen Tag stehen keine To-Dos an.'
                : 'Keine To-Dos passend zum gewählten Filter.'}
            </div>
          ) : (
            filteredRows.map((row) => {
              const done = isTodoCompletedOnDate(completions, row.todo.id, selectedDate);
              return (
                <div
                  key={`${row.todo.id}-${row.sourceLabel}`}
                  className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/80"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTodo(row.todo.id, selectedDate)}
                    className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        done
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {done && <Check className="h-3.5 w-3.5" />}
                    </span>

                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{backgroundColor: row.colorHex}}
                    />

                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-sm font-medium ${
                          done ? 'text-slate-400 line-through' : 'text-slate-900'
                        }`}
                      >
                        {row.todo.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                        <span className="truncate">{row.sourceLabel}</span>
                        {row.subLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{row.subLabel}</span>
                          </>
                        )}
                        {row.todo.recurrence_rule && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-blue-600">
                              <Repeat className="h-3 w-3" />
                              Wiederholend
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  {row.isLoose && (
                    <button
                      type="button"
                      onClick={() => onDeleteLooseTodo(row.todo.id)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title="To-Do löschen"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
