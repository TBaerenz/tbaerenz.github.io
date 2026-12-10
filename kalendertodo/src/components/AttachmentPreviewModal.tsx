import React, {useEffect, useState} from 'react';
import {Download, GripHorizontal, Loader2, X} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';
import type {AttachmentItem} from '../types/planner';

interface AttachmentPreviewModalProps {
  attachment: AttachmentItem | null;
  onClose: () => void;
  getSignedUrl: (att: AttachmentItem) => Promise<string | null>;
  onDownload: (att: AttachmentItem) => Promise<void>;
}

export function isImageAttachment(att: AttachmentItem): boolean {
  if (att.type !== 'file') return false;
  if (att.mime_type && att.mime_type.toLowerCase().startsWith('image/')) {
    return true;
  }
  const target = `${att.title || ''} ${att.storage_path || ''}`.toLowerCase();
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?|$)/i.test(target);
}

export const AttachmentPreviewModal: React.FC<AttachmentPreviewModalProps> = ({
  attachment,
  onClose,
  getSignedUrl,
  onDownload,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(
    attachment?.id ?? null
  );

  useEffect(() => {
    if (!attachment) {
      setImageUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setImageUrl(null);

    getSignedUrl(attachment)
      .then((url) => {
        if (cancelled) return;
        if (!url) {
          setError('Bild-Vorschau konnte nicht geladen werden.');
        } else {
          setImageUrl(url);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Bild konnte nicht geladen werden.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attachment, getSignedUrl]);

  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachment, onClose]);

  if (!attachment) return null;

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      await onDownload(attachment);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download fehlgeschlagen.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs sm:p-6"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={dragStyle}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          onPointerDown={onDragHandlePointerDown}
          className="flex cursor-grab touch-none items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 select-none active:cursor-grabbing"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
            <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
              {attachment.title}
            </h3>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Herunterladen</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Schließen"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Image Preview Area */}
        <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-slate-100/80 p-4 sm:p-6">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
              <span>Bild wird geladen...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          ) : imageUrl ? (
            <img
              src={imageUrl}
              alt={attachment.title}
              className="max-h-[74vh] max-w-full rounded-lg object-contain shadow-sm"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
};
