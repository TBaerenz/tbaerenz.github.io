import React, {useEffect} from 'react';
import {GripHorizontal, Repeat, X} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';

interface SeriesScopeModalProps {
  isOpen: boolean;
  title: string;
  onCancel: () => void;
  onChoose: (scope: 'single' | 'series') => void;
}

export const SeriesScopeModal: React.FC<SeriesScopeModalProps> = ({
  isOpen,
  title,
  onCancel,
  onChoose,
}) => {
  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        style={dragStyle}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          onPointerDown={onDragHandlePointerDown}
          className="flex cursor-grab touch-none items-start justify-between gap-3 select-none active:cursor-grabbing"
        >
          <div className="flex items-center gap-2">
            <GripHorizontal className="h-4 w-4 text-slate-400" />
            <Repeat className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Wiederkehrenden Termin ändern
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs text-slate-500">
          Soll die Änderung für „{title}“ nur für diesen einzelnen Tag gelten oder für die ganze Serie?
        </p>

        <div className="mt-4 space-y-2">
          <button
            type="button"
            onClick={() => onChoose('single')}
            className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-left text-xs font-medium text-white hover:bg-slate-800"
          >
            Nur diesen Termin ändern
          </button>
          <button
            type="button"
            onClick={() => onChoose('series')}
            className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            Alle Termine der Serie ändern
          </button>
        </div>
      </div>
    </div>
  );
};
