import React, {useEffect, useState} from 'react';
import {
  ExternalLink,
  FileText,
  GripHorizontal,
  Link2,
  Paperclip,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import type {AttachmentItem, EventOccurrence} from '../types/planner';
import {computeEventTheme} from '../utils/color';

interface AttachmentsModalProps {
  occurrence: EventOccurrence | null;
  onClose: () => void;
  onOpenAttachment: (att: AttachmentItem) => void;
  onAddAttachment: (
    eventId: string,
    payload: {
      type: 'link' | 'file';
      title: string;
      url?: string | null;
      pendingFile?: File;
      sub_event_id?: string | null;
    }
  ) => Promise<void>;
  onDeleteAttachment: (att: AttachmentItem) => Promise<void>;
}

export const AttachmentsModal: React.FC<AttachmentsModalProps> = ({
  occurrence,
  onClose,
  onOpenAttachment,
  onAddAttachment,
  onDeleteAttachment,
}) => {
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkSubId, setLinkSubId] = useState('');
  const [fileSubId, setFileSubId] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!occurrence) return;
    setErrorMsg(null);
    setLinkTitle('');
    setLinkUrl('');
    setLinkSubId('');
    setFileSubId('');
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

  const theme = computeEventTheme(occurrence.colorHex);
  const subMap = new Map(occurrence.subEvents.map((se) => [se.id, se.title]));

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = linkUrl.trim();
    if (!trimmedUrl) {
      setErrorMsg('Bitte einen Link oder Text eingeben.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await onAddAttachment(occurrence.event.id, {
        type: 'link',
        title: linkTitle.trim() || trimmedUrl,
        url: trimmedUrl,
        sub_event_id: linkSubId || null,
      });
      setLinkTitle('');
      setLinkUrl('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Link konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const maxBytes = 25 * 1024 * 1024;
      for (const file of files) {
        if (file.size > maxBytes) {
          setErrorMsg(`Datei "${file.name}" überschreitet das Limit von 25 MB.`);
          continue;
        }
        await onAddAttachment(occurrence.event.id, {
          type: 'file',
          title: file.name,
          pendingFile: file,
          sub_event_id: fileSubId || null,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Datei konnte nicht hochgeladen werden.');
    } finally {
      setBusy(false);
      e.target.value = '';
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
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          onPointerDown={onDragHandlePointerDown}
          className="flex cursor-grab touch-none items-center justify-between border-b border-slate-200 px-5 py-3.5 select-none active:cursor-grabbing"
          style={{backgroundColor: theme.lightBg}}
        >
          <div className="flex min-w-0 items-center gap-2">
            <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
            <Paperclip className="h-4 w-4 shrink-0" style={{color: theme.lightText}} />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-slate-900">
                Anhänge &amp; Links
              </h3>
              <p className="truncate text-xs text-slate-600">{occurrence.title}</p>
            </div>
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          {/* Existing attachments */}
          {occurrence.attachments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-400">
              Noch keine Links oder Dateien angehängt.
            </div>
          ) : (
            <div className="space-y-1.5">
              {occurrence.attachments.map((att) => {
                const subName = att.sub_event_id ? subMap.get(att.sub_event_id) : null;
                return (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenAttachment(att)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-blue-700"
                    >
                      {att.type === 'link' ? (
                        <Link2 className="h-4 w-4 shrink-0 text-blue-600" />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0 text-slate-600" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-800">{att.title}</div>
                        <div className="truncate text-[11px] text-slate-500">
                          {att.type === 'link'
                            ? att.url
                            : `${Math.max(1, Math.round((att.file_size || 0) / 1024))} KB`}
                          {subName ? ` · Unterbereich: ${subName}` : ''}
                        </div>
                      </div>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onDeleteAttachment(att)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                      title="Anhang löschen"
                      aria-label="Anhang löschen"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Add Link Form */}
          <form onSubmit={handleAddLink} className="space-y-2 border-t border-slate-100 pt-4">
            <span className="block text-xs font-semibold text-slate-700">Link hinzufügen</span>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                placeholder="Bezeichnung (optional)"
                className="min-w-[130px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
              <input
                type="text"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="Link oder Text eingeben..."
                className="min-w-[160px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
              {occurrence.subEvents.length > 0 && (
                <select
                  value={linkSubId}
                  onChange={(e) => setLinkSubId(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none"
                >
                  <option value="">Haupttermin</option>
                  {occurrence.subEvents.map((se) => (
                    <option key={se.id} value={se.id}>
                      {se.title}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="submit"
                disabled={busy || !linkUrl.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Link</span>
              </button>
            </div>
          </form>

          {/* Upload File */}
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <span className="block text-xs font-semibold text-slate-700">Datei hochladen</span>
            <div className="flex flex-wrap items-center gap-2">
              {occurrence.subEvents.length > 0 && (
                <select
                  value={fileSubId}
                  onChange={(e) => setFileSubId(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none"
                >
                  <option value="">Haupttermin</option>
                  {occurrence.subEvents.map((se) => (
                    <option key={se.id} value={se.id}>
                      {se.title}
                    </option>
                  ))}
                </select>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
                <Upload className="h-3.5 w-3.5" />
                <span>{busy ? 'Wird hochgeladen…' : 'Datei / Bild auswählen'}</span>
                <input
                  type="file"
                  multiple
                  disabled={busy}
                  onChange={handleFilePick}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
