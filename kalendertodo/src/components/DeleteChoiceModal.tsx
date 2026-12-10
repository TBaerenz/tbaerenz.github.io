import {useEffect, useState} from 'react';
import {Ban, GripHorizontal, RotateCcw, Trash2, X} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';

interface DeleteChoiceModalProps {
  isOpen: boolean;
  itemTitle: string;
  isRecurring?: boolean;
  occurrenceDate?: string;
  isCancelled?: boolean;
  onCancel: () => void;
  onToggleCancel: (scope: 'single' | 'series') => void | Promise<void>;
  onDeletePermanent: (scope: 'single' | 'series') => void | Promise<void>;
}

export function DeleteChoiceModal({
  isOpen,
  itemTitle,
  isRecurring = false,
  occurrenceDate = '',
  isCancelled = false,
  onCancel,
  onToggleCancel,
  onDeletePermanent,
}: DeleteChoiceModalProps) {
  const [scope, setScope] = useState<'single' | 'series'>('single');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setScope(isRecurring ? 'single' : 'series');
      setBusy(false);
    }
  }, [isOpen, isRecurring]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(isOpen);

  if (!isOpen) return null;

  const effectiveScope: 'single' | 'series' = isRecurring ? scope : 'series';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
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
          className="flex cursor-grab touch-none items-start justify-between gap-3 select-none active:cursor-grabbing"
        >
          <div>
            <h3 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
              <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
              <span>
                {isCancelled ? 'Ausgefallenen Termin verwalten' : 'Termin entfernen oder absagen?'}
              </span>
            </h3>
            <p className="mt-1 line-clamp-2 text-sm text-slate-600">„{itemTitle}“</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Abbrechen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs text-slate-500">
          {isCancelled
            ? 'Dieser Termin ist aktuell als ausgefallen markiert und bleibt ausgegraut als Erinnerung sichtbar. Du kannst ihn wieder aktivieren oder endgültig löschen.'
            : 'Soll der Termin als ausgefallen ausgegraut zur Erinnerung bleiben (durchgestrichen) oder endgültig gelöscht werden?'}
        </p>

        {isRecurring && (
          <div className="mt-3.5 rounded-xl border border-blue-200 bg-blue-50/70 p-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-blue-950">
              Wiederkehrender Termin — Umfang wählen:
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setScope('single')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  scope === 'single'
                    ? 'bg-blue-600 text-white'
                    : 'border border-blue-200 bg-white text-slate-700 hover:bg-blue-50'
                }`}
              >
                Nur diesen Termin ({occurrenceDate})
              </button>
              <button
                type="button"
                onClick={() => setScope('series')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  scope === 'series'
                    ? 'bg-blue-600 text-white'
                    : 'border border-blue-200 bg-white text-slate-700 hover:bg-blue-50'
                }`}
              >
                Alle Termine der Serie
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onToggleCancel(effectiveScope);
              } finally {
                setBusy(false);
              }
            }}
            className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 ${
              isCancelled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
            }`}
          >
            {isCancelled ? (
              <>
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>Termin wiederherstellen</span>
              </>
            ) : (
              <>
                <Ban className="h-4 w-4 shrink-0" />
                <span>Als ausgefallen markieren (ausgegraut)</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onDeletePermanent(effectiveScope);
              } finally {
                setBusy(false);
              }
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>Ganz löschen</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Abbrechen
          </button>
        </div>
      </div>
    </div>
  );
}

