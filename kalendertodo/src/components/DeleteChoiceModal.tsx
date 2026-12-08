import {useEffect} from 'react';
import {Check, Trash2, X} from 'lucide-react';

interface DeleteChoiceModalProps {
  isOpen: boolean;
  itemTitle: string;
  isAlreadyDone?: boolean;
  onCancel: () => void;
  onStrikeThrough: () => void;
  onDeletePermanent: () => void;
}

export function DeleteChoiceModal({
  isOpen,
  itemTitle,
  isAlreadyDone = false,
  onCancel,
  onStrikeThrough,
  onDeletePermanent,
}: DeleteChoiceModalProps) {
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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Eintrag entfernen?</h3>
            <p className="mt-1 text-sm text-slate-600 line-clamp-2">
              „{itemTitle}“
            </p>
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
          Möchtest du den Eintrag nur als erledigt durchstreichen oder endgültig löschen?
        </p>

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={onStrikeThrough}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Check className="h-4 w-4 shrink-0" />
            {isAlreadyDone ? 'Als erledigt belassen (durchgestrichen)' : 'Nur durchstreichen (erledigt)'}
          </button>

          <button
            type="button"
            onClick={onDeletePermanent}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            Ganz löschen
          </button>

          <button
            type="button"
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
