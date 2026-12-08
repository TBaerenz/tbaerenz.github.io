import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  GripVertical,
  Info,
  ListChecks,
  ListPlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomList,
  CustomListItem,
  TodoPriority,
  TodoSubtask,
} from '../types/planner';
import {getPriorityMeta} from '../utils/recurrence';
import {DeleteChoiceModal} from './DeleteChoiceModal';

const LIST_COLORS = [
  '#2563EB',
  '#059669',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#0891B2',
  '#475569',
];

interface ListsViewProps {
  lists: CustomList[];
  items: CustomListItem[];
  schemaNeedsMigration: boolean;
  onCreateList: (title: string, color: string) => Promise<CustomList | null>;
  onUpdateList: (id: string, title: string, color: string) => Promise<void>;
  onDeleteList: (id: string) => Promise<void>;
  onCreateItem: (
    listId: string,
    title: string,
    priority?: TodoPriority
  ) => Promise<void>;
  onUpdateItem: (
    id: string,
    patch: Partial<Pick<CustomListItem, 'title' | 'is_done' | 'priority' | 'subtasks' | 'sort_order'>>
  ) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onReorderItems: (orderedIds: string[]) => Promise<void>;
}

export const ListsView: React.FC<ListsViewProps> = ({
  lists,
  items,
  schemaNeedsMigration,
  onCreateList,
  onUpdateList,
  onDeleteList,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
  onReorderItems,
}) => {
  const [selectedListId, setSelectedListId] = useState<string | null>(
    () => lists[0]?.id || null
  );
  const [newListTitle, setNewListTitle] = useState('');
  const [newListColor, setNewListColor] = useState<string>(LIST_COLORS[0]);
  const [showNewListForm, setShowNewListForm] = useState(false);

  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [editListTitle, setEditListTitle] = useState('');
  const [editListColor, setEditListColor] = useState(LIST_COLORS[0]);

  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemPriority, setNewItemPriority] = useState<TodoPriority>(0);
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all');
  const [sortByPriority, setSortByPriority] = useState(false);

  const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(new Set());
  const [subtaskInputs, setSubtaskInputs] = useState<Record<string, string>>({});
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [deleteTargetItem, setDeleteTargetItem] = useState<CustomListItem | null>(null);

  useEffect(() => {
    if (lists.length === 0) {
      setSelectedListId(null);
      return;
    }
    if (!selectedListId || !lists.some((l) => l.id === selectedListId)) {
      setSelectedListId(lists[0].id);
    }
  }, [lists, selectedListId]);

  const activeList = useMemo(
    () => lists.find((l) => l.id === selectedListId) || null,
    [lists, selectedListId]
  );

  const activeItemsRaw = useMemo(() => {
    if (!activeList) return [];
    const listItems = items
      .filter((it) => it.list_id === activeList.id)
      .sort((a, b) => a.sort_order - b.sort_order);
    if (sortByPriority) {
      return [...listItems].sort(
        (a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.sort_order - b.sort_order
      );
    }
    return listItems;
  }, [activeList, items, sortByPriority]);

  const filteredItems = useMemo(() => {
    return activeItemsRaw.filter((it) => {
      if (filter === 'open') return !it.is_done;
      if (filter === 'done') return it.is_done;
      return true;
    });
  }, [activeItemsRaw, filter]);

  const doneCount = activeItemsRaw.filter((it) => it.is_done).length;

  const toggleExpand = (itemId: string) => {
    setExpandedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const moveItem = async (itemId: string, delta: -1 | 1) => {
    const ids = activeItemsRaw.map((it) => it.id);
    const idx = ids.indexOf(itemId);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
    const next = [...ids];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    await onReorderItems(next);
  };

  const handleToggleSubtask = async (item: CustomListItem, subtaskId: string) => {
    const nextSubtasks: TodoSubtask[] = (item.subtasks || []).map((st) =>
      st.id === subtaskId ? {...st, completed: !st.completed} : st
    );
    await onUpdateItem(item.id, {subtasks: nextSubtasks});
  };

  const handleAddSubtask = async (item: CustomListItem) => {
    const title = (subtaskInputs[item.id] || '').trim();
    if (!title) return;
    const nextSubtasks: TodoSubtask[] = [
      ...(item.subtasks || []),
      {id: crypto.randomUUID(), title, completed: false, completed_dates: []},
    ];
    await onUpdateItem(item.id, {subtasks: nextSubtasks});
    setSubtaskInputs((prev) => ({...prev, [item.id]: ''}));
  };

  const handleDeleteSubtask = async (item: CustomListItem, subtaskId: string) => {
    const nextSubtasks = (item.subtasks || []).filter((st) => st.id !== subtaskId);
    await onUpdateItem(item.id, {subtasks: nextSubtasks});
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50/50 md:flex-row">
      {/* Sidebar / Mobile Top Switcher */}
      <aside className="flex shrink-0 flex-col border-b border-slate-200 bg-white md:w-72 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Eigene Listen</h2>
            <p className="text-[11px] text-slate-500">
              Unabhängig vom Kalender
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewListForm((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <ListPlus className="h-3.5 w-3.5" />
            <span>Neu</span>
          </button>
        </div>

        {showNewListForm && (
          <form
            className="space-y-2.5 border-b border-slate-200 bg-slate-50/80 p-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newListTitle.trim()) return;
              const created = await onCreateList(newListTitle.trim(), newListColor);
              setNewListTitle('');
              setShowNewListForm(false);
              if (created) setSelectedListId(created.id);
            }}
          >
            <input
              type="text"
              autoFocus
              value={newListTitle}
              onChange={(e) => setNewListTitle(e.target.value)}
              placeholder="z. B. Einkaufsliste, Packliste..."
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {LIST_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewListColor(hex)}
                    className={`h-5 w-5 rounded-full border transition-transform ${
                      newListColor === hex
                        ? 'scale-110 border-slate-900 ring-2 ring-slate-300'
                        : 'border-black/15'
                    }`}
                    style={{backgroundColor: hex}}
                    aria-label={`Farbe ${hex}`}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={!newListTitle.trim()}
                className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
              >
                Anlegen
              </button>
            </div>
          </form>
        )}

        {/* List selector */}
        <div className="flex gap-1.5 overflow-x-auto p-2.5 md:flex-1 md:flex-col md:overflow-y-auto">
          {lists.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-400">
              Noch keine Listen erstellt. Klicke auf „Neu“, um eine Liste anzulegen.
            </p>
          ) : (
            lists.map((list) => {
              const isSelected = list.id === activeList?.id;
              const listCount = items.filter((it) => it.list_id === list.id).length;
              const listOpenCount = items.filter(
                (it) => it.list_id === list.id && !it.is_done
              ).length;

              return (
                <button
                  key={list.id}
                  type="button"
                  onClick={() => setSelectedListId(list.id)}
                  className={`flex shrink-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors md:w-full ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/30"
                      style={{backgroundColor: list.color}}
                    />
                    <span className="truncate font-semibold">{list.title}</span>
                  </div>
                  <span
                    className={`font-mono-tabular shrink-0 text-[11px] ${
                      isSelected ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {listOpenCount}/{listCount}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main List Detail Area */}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-6 pb-24 sm:px-6">
          {schemaNeedsMigration && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Hinweis: Die neuen Spalten/Tabellen (Listen, Prioritäten, Unteraufgaben) fehlen noch in deinem Supabase-SQL-Schema. Solange werden sie lokal auf diesem Gerät zwischengespeichert.
              </span>
            </div>
          )}

          {!activeList ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <ListChecks className="mx-auto h-10 w-10 text-slate-300" />
              <h3 className="mt-3 text-base font-bold text-slate-800">
                Eigene Listen unabhängig vom Kalender
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Erstelle Einkaufslisten, Projekt-Backlogs, Packlisten oder Ideensammlungen mit Prioritäten und Unteraufgaben.
              </p>
              <button
                type="button"
                onClick={() => setShowNewListForm(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                <span>Erste Liste anlegen</span>
              </button>
            </div>
          ) : (
            <>
              {/* Active List Header */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                {editingListId === activeList.id ? (
                  <form
                    className="flex flex-1 flex-wrap items-center gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!editListTitle.trim()) return;
                      await onUpdateList(activeList.id, editListTitle.trim(), editListColor);
                      setEditingListId(null);
                    }}
                  >
                    <input
                      type="text"
                      value={editListTitle}
                      onChange={(e) => setEditListTitle(e.target.value)}
                      className="min-w-[160px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold outline-none focus:border-blue-500"
                      autoFocus
                    />
                    <div className="flex items-center gap-1">
                      {LIST_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setEditListColor(hex)}
                          className={`h-5 w-5 rounded-full border ${
                            editListColor === hex
                              ? 'scale-110 border-slate-900 ring-2 ring-slate-300'
                              : 'border-black/15'
                          }`}
                          style={{backgroundColor: hex}}
                        />
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      Speichern
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingListId(null)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                    >
                      Abbrechen
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-4 w-4 rounded-full border border-black/10"
                      style={{backgroundColor: activeList.color}}
                    />
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-slate-900">
                        {activeList.title}
                      </h2>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {doneCount} / {activeItemsRaw.length} erledigt
                      </p>
                    </div>
                  </div>
                )}

                {editingListId !== activeList.id && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingListId(activeList.id);
                        setEditListTitle(activeList.title);
                        setEditListColor(activeList.color);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Umbenennen</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteList(activeList.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Liste löschen</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Filter & Sort Controls */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
                  {(
                    [
                      {key: 'all', label: 'Alle'},
                      {key: 'open', label: 'Offen'},
                      {key: 'done', label: 'Erledigt'},
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setFilter(f.key)}
                      className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        filter === f.key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setSortByPriority((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    sortByPriority
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Nach Priorität sortieren
                </button>
              </div>

              {/* Quick Add Item */}
              <form
                className="mt-3 flex flex-wrap gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newItemTitle.trim()) return;
                  await onCreateItem(activeList.id, newItemTitle.trim(), newItemPriority);
                  setNewItemTitle('');
                  setNewItemPriority(0);
                }}
              >
                <input
                  type="text"
                  value={newItemTitle}
                  onChange={(e) => setNewItemTitle(e.target.value)}
                  placeholder="Neuen Listeneintrag hinzufügen..."
                  className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                />
                <select
                  value={newItemPriority}
                  onChange={(e) =>
                    setNewItemPriority(Number(e.target.value) as TodoPriority)
                  }
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 outline-none"
                  aria-label="Priorität"
                >
                  <option value={0}>Prio: Normal</option>
                  <option value={1}>Prio: Niedrig</option>
                  <option value={2}>Prio: Mittel</option>
                  <option value={3}>Prio: Hoch</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  <span>Hinzufügen</span>
                </button>
              </form>

              {/* Items List */}
              <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {filteredItems.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">
                    {activeItemsRaw.length === 0
                      ? 'Diese Liste ist noch leer.'
                      : 'Keine Einträge passend zum Filter.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredItems.map((item) => {
                      const rawIdx = activeItemsRaw.findIndex((x) => x.id === item.id);
                      const isExpanded = expandedItemIds.has(item.id);
                      const subtasks = item.subtasks || [];
                      const doneSubCount = subtasks.filter((st) => st.completed).length;
                      const prioMeta = getPriorityMeta(item.priority);

                      return (
                        <div
                          key={item.id}
                          draggable={!sortByPriority}
                          onDragStart={() => setDraggingItemId(item.id)}
                          onDragOver={(e) => {
                            if (!sortByPriority && draggingItemId && draggingItemId !== item.id) {
                              e.preventDefault();
                            }
                          }}
                          onDrop={async (e) => {
                            e.preventDefault();
                            if (!draggingItemId || draggingItemId === item.id || sortByPriority) {
                              return;
                            }
                            const ids = activeItemsRaw.map((x) => x.id);
                            const from = ids.indexOf(draggingItemId);
                            const to = ids.indexOf(item.id);
                            setDraggingItemId(null);
                            if (from !== -1 && to !== -1) {
                              const next = [...ids];
                              const [moved] = next.splice(from, 1);
                              next.splice(to, 0, moved);
                              await onReorderItems(next);
                            }
                          }}
                          onDragEnd={() => setDraggingItemId(null)}
                          className={`px-4 py-3 hover:bg-slate-50/80 ${
                            draggingItemId === item.id ? 'opacity-50' : ''
                          }`}
                        >
                          <div className="flex min-h-[44px] items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              {!sortByPriority && (
                                <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300" />
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateItem(item.id, {is_done: !item.is_done})
                                }
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                                  item.is_done
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                                aria-label="Abhaken"
                              >
                                {item.is_done && <Check className="h-3.5 w-3.5" />}
                              </button>

                              {/* Click item body to toggle subtasks */}
                              <button
                                type="button"
                                onClick={() => toggleExpand(item.id)}
                                className="min-w-0 flex-1 text-left"
                                title="Klicken zum Auf- oder Zuklappen der Unteraufgaben"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`text-sm font-medium ${
                                      item.is_done
                                        ? 'text-slate-400 line-through'
                                        : 'text-slate-900'
                                    }`}
                                  >
                                    {item.title}
                                  </span>
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                                  )}
                                </div>

                                {(prioMeta.shortLabel || subtasks.length > 0) && (
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                    {prioMeta.shortLabel && (
                                      <span className="font-semibold text-slate-700">
                                        Priorität: {prioMeta.shortLabel}
                                      </span>
                                    )}
                                    {subtasks.length > 0 && (
                                      <>
                                        {prioMeta.shortLabel && (
                                          <span aria-hidden="true">·</span>
                                        )}
                                        <span className="font-mono-tabular inline-flex items-center gap-1 font-semibold text-slate-700">
                                          <ListChecks className="h-3.5 w-3.5 text-slate-400" />
                                          {doneSubCount} von {subtasks.length} abgeschlossen
                                        </span>
                                      </>
                                    )}
                                  </div>
                                )}
                              </button>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <select
                                value={item.priority ?? 0}
                                onChange={(e) =>
                                  void onUpdateItem(item.id, {
                                    priority: Number(e.target.value) as TodoPriority,
                                  })
                                }
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium outline-none ${prioMeta.className}`}
                                aria-label="Priorität ändern"
                              >
                                <option value={0}>Normal</option>
                                <option value={1}>Niedrig</option>
                                <option value={2}>Mittel</option>
                                <option value={3}>Hoch</option>
                              </select>

                              {!sortByPriority && activeItemsRaw.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    disabled={rawIdx <= 0}
                                    onClick={() => void moveItem(item.id, -1)}
                                    className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                                    title="Nach oben"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rawIdx >= activeItemsRaw.length - 1}
                                    onClick={() => void moveItem(item.id, 1)}
                                    className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                                    title="Nach unten"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => setDeleteTargetItem(item)}
                                className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                title="Durchstreichen oder ganz löschen"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          {/* Expandable Subtasks */}
                          {isExpanded && (
                            <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2.5 pl-8">
                              {subtasks.map((st) => (
                                <div
                                  key={st.id}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleSubtask(item, st.id)}
                                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                  >
                                    <span
                                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                        st.completed
                                          ? 'border-blue-600 bg-blue-600 text-white'
                                          : 'border-slate-300 bg-white'
                                      }`}
                                    >
                                      {st.completed && <Check className="h-3 w-3 stroke-[3]" />}
                                    </span>
                                    <span
                                      className={`truncate ${
                                        st.completed
                                          ? 'text-slate-400 line-through'
                                          : 'text-slate-800'
                                      }`}
                                    >
                                      {st.title}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteSubtask(item, st.id)}
                                    className="rounded p-1 text-slate-400 hover:text-red-600"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ))}

                              <form
                                className="flex items-center gap-2 pt-1"
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  await handleAddSubtask(item);
                                }}
                              >
                                <input
                                  type="text"
                                  value={subtaskInputs[item.id] || ''}
                                  onChange={(e) =>
                                    setSubtaskInputs((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Neue Unteraufgabe..."
                                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                />
                                <button
                                  type="submit"
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  + Unteraufgabe
                                </button>
                              </form>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <DeleteChoiceModal
        isOpen={deleteTargetItem !== null}
        itemTitle={deleteTargetItem?.title || ''}
        isAlreadyDone={deleteTargetItem?.is_done}
        onCancel={() => setDeleteTargetItem(null)}
        onStrikeThrough={async () => {
          if (deleteTargetItem) {
            await onUpdateItem(deleteTargetItem.id, {is_done: true});
          }
          setDeleteTargetItem(null);
        }}
        onDeletePermanent={async () => {
          if (deleteTargetItem) {
            await onDeleteItem(deleteTargetItem.id);
          }
          setDeleteTargetItem(null);
        }}
      />
    </div>
  );
};
