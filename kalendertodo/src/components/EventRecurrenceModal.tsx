import {useEffect, useState} from 'react';
import {GripHorizontal, Repeat, X} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import type {EventOccurrence, RecurrenceRule} from '../types/planner';
import {parseLocalDate} from '../utils/date';
import {formatRecurrenceSummary} from '../utils/recurrence';
import {RecurrenceEditor} from './RecurrenceEditor';

interface EventRecurrenceModalProps {
  occurrence: EventOccurrence | null;
  onClose: () => void;
  onSave: (eventId: string, rule: RecurrenceRule | null) => Promise<void>;
}

export function EventRecurrenceModal({
  occurrence,
  onClose,
  onSave,
}: EventRecurrenceModalProps) {
  const [rule, setRule] = useState<RecurrenceRule | null>(
    occurrence?.event.recurrence_rule ?? null
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (occurrence) {
      setRule(occurrence.event.recurrence_rule ?? null);
      setSaving(false);
    }
  }, [occurrence]);

  useEffect(() => {
    if (!occurrence) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [occurrence, onClose]);

  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(
    occurrence?.occurrenceKey ?? null
  );

  if (!occurrence) return null;

  const defaultWeekday = parseLocalDate(occurrence.originalDate).getDay();

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={dragStyle}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          onPointerDown={onDragHandlePointerDown}
          className="mb-3 flex cursor-grab touch-none items-start justify-between gap-2 select-none active:cursor-grabbing"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
              <Repeat className="h-4 w-4 shrink-0 text-blue-600" />
              <span>Wiederholung einstellen</span>
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {occurrence.title} · {formatRecurrenceSummary(rule)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Schließen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <RecurrenceEditor
          value={rule}
          onChange={setRule}
          defaultWeekday={defaultWeekday}
        />

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Abbrechen
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(occurrence.event.id, rule);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? 'Speichert…' : 'Übernehmen'}
          </button>
        </div>
      </div>
    </div>
  );
}
