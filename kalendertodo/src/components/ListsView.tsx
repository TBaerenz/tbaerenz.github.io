import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {motion} from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  GripHorizontal,
  GripVertical,
  Info,
  ListChecks,
  ListPlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import type {
  CustomList,
  CustomListItem,
  TodoPriority,
  TodoSubtask,
} from '../types/planner';
import {
  compareTodosByPriority,
  computeArrowMoveWithPriority,
  computeDropReorderWithPriority,
  getPriorityMeta,
  nextTodoPriority,
  normalizeTodoPriority,
} from '../utils/recurrence';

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
  onReorderItems: (
    orderedIds: string[],
    priorityUpdates?: Record<string, TodoPriority>
  ) => Promise<void>;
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
  const [selectedListId, setSelectedListId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem('kalendertodo-selected-list-id');
      if (saved) return saved;
    } catch {
      // ignore
    }
    return lists[0]?.id || null;
  });

  useEffect(() => {
    try {
      if (selectedListId) {
        localStorage.setItem('kalendertodo-selected-list-id', selectedListId);
      }
    } catch {
      // ignore
    }
  }, [selectedListId]);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListColor, setNewListColor] = useState<string>(LIST_COLORS[0]);
  const [showNewListForm, setShowNewListForm] = useState(false);

  const [isRenamingTitle, setIsRenamingTitle] = useState(false);
  const [renameTitleVal, setRenameTitleVal] = useState('');
  const [showColorPicker, setShowColorPicker] = useState(false);
  const colorPickerRef = useRef<HTMLDivElement | null>(null);
  const colorPickerDrag = useDraggableFloating(showColorPicker);

  useEffect(() => {
    setIsRenamingTitle(false);
    setShowColorPicker(false);
  }, [selectedListId]);

  useEffect(() => {
    if (!showColorPicker) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (
        colorPickerRef.current &&
        !colorPickerRef.current.contains(e.target as Node)
      ) {
        setShowColorPicker(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowColorPicker(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showColorPicker]);

  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemPriority, setNewItemPriority] = useState<TodoPriority>(1);
  const [showDoneItems, setShowDoneItems] = useState(false);

  const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(new Set());
  const [subtaskInputs, setSubtaskInputs] = useState<Record<string, string>>({});
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);

  const [recentlyMovedItemId, setRecentlyMovedItemId] = useState<string | null>(null);
  const recentTimerRef = useRef<number | null>(null);
  const markRecentlyMoved = useCallback((itemId: string) => {
    setRecentlyMovedItemId(itemId);
    if (recentTimerRef.current) window.clearTimeout(recentTimerRef.current);
    recentTimerRef.current = window.setTimeout(() => {
      setRecentlyMovedItemId((prev) => (prev === itemId ? null : prev));
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (recentTimerRef.current) window.clearTimeout(recentTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (lists.length === 0) {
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
    return items
      .filter((it) => it.list_id === activeList.id)
      .sort(compareTodosByPriority);
  }, [activeList, items]);

  const openItems = useMemo(
    () => activeItemsRaw.filter((it) => !it.is_done),
    [activeItemsRaw]
  );
  const doneItems = useMemo(
    () => activeItemsRaw.filter((it) => it.is_done),
    [activeItemsRaw]
  );

  const doneCount = doneItems.length;

  const toggleExpand = (itemId: string) => {
    setExpandedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const moveItem = async (itemId: string, delta: -1 | 1) => {
    const res = computeArrowMoveWithPriority(openItems, itemId, delta);
    if (!res || res.orderedIds.length === 0) return;
    markRecentlyMoved(itemId);
    await onReorderItems(
      [...res.orderedIds, ...doneItems.map((d) => d.id)],
      Object.keys(res.priorityUpdates).length > 0 ? res.priorityUpdates : undefined
    );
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
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div ref={colorPickerRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowColorPicker((v) => !v)}
                      className="block h-5 w-5 cursor-pointer rounded-full border border-black/15 transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-slate-300"
                      style={{backgroundColor: activeList.color}}
                      title="Klicken: Listenfarbe ändern"
                      aria-label="Listenfarbe ändern"
                    />
                    {showColorPicker && (
                      <div
                        style={colorPickerDrag.dragStyle}
                        onPointerDown={colorPickerDrag.onDragHandlePointerDown}
                        className="absolute left-0 top-full z-30 mt-2 flex cursor-grab touch-none items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-lg select-none active:cursor-grabbing"
                      >
                        <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        {LIST_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => {
                              setShowColorPicker(false);
                              if (hex !== activeList.color) {
                                void onUpdateList(activeList.id, activeList.title, hex);
                              }
                            }}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 ${
                              activeList.color === hex
                                ? 'scale-110 border-slate-900 ring-2 ring-slate-300'
                                : 'border-black/15'
                            }`}
                            style={{backgroundColor: hex}}
                            aria-label={`Farbe ${hex}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {isRenamingTitle ? (
                      <input
                        type="text"
                        autoFocus
                        value={renameTitleVal}
                        onChange={(e) => setRenameTitleVal(e.target.value)}
                        onBlur={async () => {
                          const clean = renameTitleVal.trim();
                          setIsRenamingTitle(false);
                          if (clean && clean !== activeList.title) {
                            await onUpdateList(activeList.id, clean, activeList.color);
                          }
                        }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const clean = renameTitleVal.trim();
                            setIsRenamingTitle(false);
                            if (clean && clean !== activeList.title) {
                              await onUpdateList(activeList.id, clean, activeList.color);
                            }
                          } else if (e.key === 'Escape') {
                            setIsRenamingTitle(false);
                          }
                        }}
                        className="w-full max-w-sm rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-lg font-bold tracking-tight text-slate-900 outline-none focus:border-blue-600"
                        aria-label="Listenname"
                      />
                    ) : (
                      <h2
                        onClick={() => {
                          setRenameTitleVal(activeList.title);
                          setIsRenamingTitle(true);
                        }}
                        className="inline-block max-w-full cursor-text truncate rounded px-1 -mx-1 text-xl font-bold tracking-tight text-slate-900 hover:bg-slate-100"
                        title="Klicken: Liste umbenennen"
                      >
                        {activeList.title}
                      </h2>
                    )}
                    <p className="font-mono-tabular text-xs text-slate-500">
                      {doneCount} / {activeItemsRaw.length} erledigt
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void onDeleteList(activeList.id)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 transition-colors hover:bg-red-100 hover:text-red-700"
                  title="Liste löschen"
                  aria-label="Liste löschen"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              {/* Quick Add Item */}
              <form
                className="mt-4 flex flex-wrap gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newItemTitle.trim()) return;
                  await onCreateItem(
                    activeList.id,
                    newItemTitle.trim(),
                    normalizeTodoPriority(newItemPriority)
                  );
                  setNewItemTitle('');
                  setNewItemPriority(1);
                }}
              >
                <input
                  type="text"
                  value={newItemTitle}
                  onChange={(e) => setNewItemTitle(e.target.value)}
                  placeholder="Neuen Listeneintrag hinzufügen..."
                  className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() =>
                    setNewItemPriority((prev) => nextTodoPriority(prev))
                  }
                  className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                    getPriorityMeta(newItemPriority).className
                  }`}
                  title="Priorität durch Klick wechseln (Niedrig → Mittel → Hoch)"
                  aria-label="Priorität wechseln"
                >
                  {getPriorityMeta(newItemPriority).shortLabel}
                </button>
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
                {activeItemsRaw.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">
                    Diese Liste ist noch leer.
                  </div>
                ) : (
                  <div>
                    {(() => {
                      const hasMixedTiers =
                        new Set(openItems.map((it) => normalizeTodoPriority(it.priority)))
                          .size > 1;
                      const renderListItem = (
                        item: CustomListItem,
                        idx: number,
                        isDoneSection: boolean
                      ) => {
                        const isExpanded = expandedItemIds.has(item.id);
                        const subtasks = item.subtasks || [];
                        const doneSubCount = subtasks.filter((st) => st.completed).length;
                        const prioMeta = getPriorityMeta(item.priority);
                        const isRecent = recentlyMovedItemId === item.id;
                        const isDropBefore =
                          !isDoneSection &&
                          dragTarget?.id === item.id &&
                          dragTarget.position === 'before';
                        const isDropAfter =
                          !isDoneSection &&
                          dragTarget?.id === item.id &&
                          dragTarget.position === 'after';

                        const prevItem = !isDoneSection && idx > 0 ? openItems[idx - 1] : null;
                        const itemPrio = normalizeTodoPriority(item.priority);
                        const prevPrio = prevItem
                          ? normalizeTodoPriority(prevItem.priority)
                          : null;
                        const showTierDivider =
                          !isDoneSection &&
                          ((idx === 0 && (hasMixedTiers || itemPrio > 1)) ||
                            (prevPrio !== null && prevPrio !== itemPrio));

                        return (
                          <React.Fragment key={item.id}>
                            {showTierDivider && (
                              <div className="flex items-center gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-1 first:border-t-0">
                                <span className="h-px flex-1 bg-slate-300" />
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  Priorität: {prioMeta.shortLabel}
                                </span>
                                <span className="h-px flex-1 bg-slate-300" />
                              </div>
                            )}
                            <motion.div
                              layout
                              transition={{type: 'spring', stiffness: 420, damping: 32}}
                              className="border-t border-slate-100 first:border-t-0"
                            >
                              <div
                                draggable={!isDoneSection}
                                onDragStart={() => {
                                  if (isDoneSection) return;
                                  setDraggingItemId(item.id);
                                }}
                                onDragOver={(e) => {
                                  if (
                                    isDoneSection ||
                                    !draggingItemId ||
                                    draggingItemId === item.id
                                  ) {
                                    return;
                                  }
                                  e.preventDefault();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const position =
                                    e.clientY - rect.top < rect.height / 2
                                      ? 'before'
                                      : 'after';
                                  setDragTarget({id: item.id, position});
                                }}
                                onDragLeave={(e) => {
                                  if (
                                    !e.currentTarget.contains(
                                      e.relatedTarget as Node | null
                                    )
                                  ) {
                                    setDragTarget((prev) =>
                                      prev?.id === item.id ? null : prev
                                    );
                                  }
                                }}
                                onDrop={async (e) => {
                                  if (isDoneSection) return;
                                  e.preventDefault();
                                  if (!draggingItemId || draggingItemId === item.id) {
                                    setDragTarget(null);
                                    return;
                                  }
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const position =
                                    e.clientY - rect.top < rect.height / 2
                                      ? 'before'
                                      : 'after';
                                  const res = computeDropReorderWithPriority(
                                    openItems,
                                    draggingItemId,
                                    item.id,
                                    position
                                  );
                                  const movedId = draggingItemId;
                                  setDraggingItemId(null);
                                  setDragTarget(null);
                                  if (res && res.orderedIds.length > 0) {
                                    markRecentlyMoved(movedId);
                                    await onReorderItems(
                                      [...res.orderedIds, ...doneItems.map((d) => d.id)],
                                      Object.keys(res.priorityUpdates).length > 0
                                        ? res.priorityUpdates
                                        : undefined
                                    );
                                  }
                                }}
                                onDragEnd={() => {
                                  setDraggingItemId(null);
                                  setDragTarget(null);
                                }}
                                className={`px-4 py-3 transition-colors hover:bg-slate-50/80 ${
                                  draggingItemId === item.id ? 'opacity-50' : ''
                                } ${
                                  isRecent
                                    ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500'
                                    : ''
                                } ${
                                  isDropBefore ? 'border-t-4 border-t-blue-500' : ''
                                } ${
                                  isDropAfter ? 'border-b-4 border-b-blue-500' : ''
                                }`}
                              >
                                <div className="flex min-h-[44px] items-center justify-between gap-2">
                                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                    {!isDoneSection && (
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

                                      {subtasks.length > 0 && (
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                          <span className="font-mono-tabular inline-flex items-center gap-1 font-semibold text-slate-700">
                                            <ListChecks className="h-3.5 w-3.5 text-slate-400" />
                                            {doneSubCount} von {subtasks.length} abgeschlossen
                                          </span>
                                        </div>
                                      )}
                                    </button>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        markRecentlyMoved(item.id);
                                        void onUpdateItem(item.id, {
                                          priority: nextTodoPriority(item.priority),
                                        });
                                      }}
                                      className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${prioMeta.className}`}
                                      title="Priorität durch Klick wechseln (Niedrig → Mittel → Hoch)"
                                      aria-label="Priorität ändern"
                                    >
                                      {prioMeta.shortLabel}
                                    </button>

                                    {!isDoneSection && openItems.length > 1 && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={idx <= 0}
                                          onClick={() => void moveItem(item.id, -1)}
                                          className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                                          title="Nach oben"
                                        >
                                          <ArrowUp className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx >= openItems.length - 1}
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
                                      onClick={() => void onDeleteItem(item.id)}
                                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                      title="Eintrag löschen"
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
                            </motion.div>
                          </React.Fragment>
                        );
                      };

                      return (
                        <>
                          {openItems.length === 0 ? (
                            <div className="px-4 py-6 text-center text-xs text-slate-400">
                              Alle Einträge in dieser Liste sind erledigt.
                            </div>
                          ) : (
                            openItems.map((it, idx) => renderListItem(it, idx, false))
                          )}

                          {doneItems.length > 0 && (
                            <div className="border-t border-slate-200 bg-slate-50/70">
                              <button
                                type="button"
                                onClick={() => setShowDoneItems((v) => !v)}
                                className="flex w-full items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100/80 hover:text-slate-800"
                              >
                                {showDoneItems ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                                <span>Erledigte To-Dos ({doneItems.length})</span>
                              </button>
                              {showDoneItems && (
                                <div className="divide-y divide-slate-100 border-t border-slate-200 bg-white">
                                  {doneItems.map((it, idx) => renderListItem(it, idx, true))}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
