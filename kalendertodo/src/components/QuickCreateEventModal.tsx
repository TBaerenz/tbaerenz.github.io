import React, {useEffect, useMemo, useState} from 'react';
import {GripHorizontal, Palette, Plus, X} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import type {SaveEventPayload} from '../hooks/usePlannerData';
import type {Category} from '../types/planner';
import {computeEventTheme} from '../utils/color';
import {dateAndTimeToIso} from '../utils/date';
import {ClockTimePicker} from './ClockTimePicker';
import {ColorWheel} from './ColorWheel';

interface QuickCreateEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  initialDate: string;
  initialStartTime: string;
  initialEndTime: string;
  onCreate: (payload: SaveEventPayload) => Promise<unknown>;
}

function normalizeTimeForInput(t: string): string {
  return t === '24:00' ? '23:59' : t;
}

export const QuickCreateEventModal: React.FC<QuickCreateEventModalProps> = ({
  isOpen,
  onClose,
  categories,
  initialDate,
  initialStartTime,
  initialEndTime,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [dateStr, setDateStr] = useState(initialDate);
  const [startTime, setStartTime] = useState(normalizeTimeForInput(initialStartTime));
  const [endTime, setEndTime] = useState(normalizeTimeForInput(initialEndTime));
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [customColor, setCustomColor] = useState<string | null>(null);
  const [showColorWheel, setShowColorWheel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle('');
    setDateStr(initialDate);
    setStartTime(normalizeTimeForInput(initialStartTime));
    setEndTime(normalizeTimeForInput(initialEndTime));
    setCategoryId(categories[0]?.id ?? null);
    setCustomColor(null);
    setShowColorWheel(false);
    setErrorMsg(null);
    setSubmitting(false);
  }, [isOpen, initialDate, initialStartTime, initialEndTime, categories]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const activeColorHex = useMemo(() => {
    if (customColor) return customColor;
    const cat = categories.find((c) => c.id === categoryId);
    return cat?.color || '#2563EB';
  }, [customColor, categoryId, categories]);

  const theme = computeEventTheme(activeColorHex);
  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(isOpen);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Bitte einen Titel eingeben.');
      return;
    }
    if (!startTime || !endTime || endTime <= startTime) {
      setErrorMsg('Die Endzeit muss nach der Startzeit liegen.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onCreate({
        title: title.trim(),
        category_id: categoryId,
        custom_color: customColor,
        start_at: dateAndTimeToIso(dateStr, startTime),
        end_at: dateAndTimeToIso(dateStr, endTime),
        recurrence_rule: null,
        subEvents: [],
        todos: [],
        attachments: [],
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Termin konnte nicht angelegt werden.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={dragStyle}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          onPointerDown={onDragHandlePointerDown}
          className="flex cursor-grab touch-none items-center justify-between border-b border-slate-200 px-5 py-3.5 select-none active:cursor-grabbing"
          style={{backgroundColor: theme.lightBg}}
        >
          <div className="flex items-center gap-2">
            <GripHorizontal className="h-4 w-4 text-slate-400" />
            <span
              className="h-3.5 w-3.5 rounded border"
              style={{backgroundColor: theme.surfaceBg, borderColor: theme.surfaceBorder}}
            />
            <h2 className="text-sm font-bold text-slate-900">Neuer Termin</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-white/80 hover:text-slate-900"
            aria-label="Schließen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700">Titel</label>
            <input
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="z. B. Vorlesung, Fokus-Block..."
              className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Datum</label>
              <input
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="font-mono-tabular mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Start</label>
              <ClockTimePicker
                value={startTime}
                onChange={setStartTime}
                ariaLabel="Startzeit"
                className="mt-1 w-full rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Ende</label>
              <ClockTimePicker
                value={endTime}
                onChange={setEndTime}
                ariaLabel="Endzeit"
                className="mt-1 w-full rounded-xl"
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Kategorie &amp; Farbe</span>
              <button
                type="button"
                onClick={() => {
                  if (!showColorWheel && !customColor) setCustomColor(activeColorHex);
                  setShowColorWheel((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                <Palette className="h-3 w-3" />
                <span>{showColorWheel ? 'Ausblenden' : 'Farbenrad'}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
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
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/10"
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
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  customColor
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-white/40"
                  style={{backgroundColor: customColor || activeColorHex}}
                />
                <span>Eigene Farbe</span>
              </button>
            </div>

            {showColorWheel && (
              <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <ColorWheel
                  value={customColor || activeColorHex}
                  onChange={(hex) => setCustomColor(hex)}
                  size={132}
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={submitting || !title.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Erstellen</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
