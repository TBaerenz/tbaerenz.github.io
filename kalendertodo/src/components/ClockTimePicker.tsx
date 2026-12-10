import React, {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Clock, GripHorizontal, X} from 'lucide-react';
import {useDraggableFloating} from '../hooks/useDraggableFloating';

interface ClockTimePickerProps {
  value: string; // 'HH:MM' or '' when allowEmpty
  onChange: (nextValue: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  allowEmpty?: boolean;
  compact?: boolean;
  hideIcon?: boolean;
  className?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseHHMM(val: string): {hour: number; minute: number} {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec((val || '').trim());
  if (!match) return {hour: 9, minute: 0};
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return {
    hour: Number.isFinite(h) ? h : 9,
    minute: Number.isFinite(m) ? m : 0,
  };
}

const DIAL_SIZE = 256;
const CENTER = DIAL_SIZE / 2;
const OUTER_RADIUS = 96;
const INNER_RADIUS = 62;
const INNER_THRESHOLD = 78;

export const ClockTimePicker: React.FC<ClockTimePickerProps> = ({
  value,
  onChange,
  ariaLabel = 'Uhrzeit wählen',
  placeholder = '--:--',
  allowEmpty = false,
  compact = false,
  hideIcon = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'hour' | 'minute'>('hour');
  const [draftHour, setDraftHour] = useState<number>(() => parseHHMM(value).hour);
  const [draftMinute, setDraftMinute] = useState<number>(() => parseHHMM(value).minute);
  const {dragStyle, onDragHandlePointerDown} = useDraggableFloating(open);

  const dialRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const modeRef = useRef<'hour' | 'minute'>('hour');
  modeRef.current = mode;
  const draftHourRef = useRef(draftHour);
  draftHourRef.current = draftHour;
  const draftMinuteRef = useRef(draftMinute);
  draftMinuteRef.current = draftMinute;

  useEffect(() => {
    if (!open) return;
    const parsed = parseHHMM(value);
    setDraftHour(parsed.hour);
    setDraftMinute(parsed.minute);
    setMode('hour');
  }, [open, value]);

  const commitAndClose = useCallback(
    (h: number, m: number) => {
      onChange(`${pad2(h)}:${pad2(m)}`);
      setOpen(false);
    },
    [onChange]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commitAndClose(draftHourRef.current, draftMinuteRef.current);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, commitAndClose]);

  const updateFromPointer = useCallback((clientX: number, clientY: number) => {
    const dial = dialRef.current;
    if (!dial) return {h: draftHourRef.current, m: draftMinuteRef.current};
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    // Angle in degrees where 12 o'clock = 0, clockwise 0..360
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (angle < 0) angle += 360;

    if (modeRef.current === 'hour') {
      const sector = Math.round(angle / 30) % 12; // 0..11
      const isInner = dist < INNER_THRESHOLD * (rect.width / DIAL_SIZE);
      const nextH = isInner ? sector + 12 : sector;
      draftHourRef.current = nextH;
      setDraftHour(nextH);
      return {h: nextH, m: draftMinuteRef.current};
    } else {
      const nextM = Math.round(angle / 6) % 60;
      draftMinuteRef.current = nextM;
      setDraftMinute(nextM);
      return {h: draftHourRef.current, m: nextM};
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      updateFromPointer(e.clientX, e.clientY);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      const {h, m} = updateFromPointer(e.clientX, e.clientY);
      if (modeRef.current === 'hour') {
        setMode('minute');
      } else {
        commitAndClose(h, m);
      }
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [open, updateFromPointer, commitAndClose]);

  const outerHours = Array.from({length: 12}, (_, i) => i); // 00..11
  const innerHours = Array.from({length: 12}, (_, i) => i + 12); // 12..23
  const minuteLabels = Array.from({length: 12}, (_, i) => i * 5); // 00..55

  const handAngleDeg =
    mode === 'hour' ? (draftHour % 12) * 30 : draftMinute * 6;
  const handRadius =
    mode === 'hour'
      ? draftHour >= 12
        ? INNER_RADIUS
        : OUTER_RADIUS
      : OUTER_RADIUS;
  const handRad = ((handAngleDeg - 90) * Math.PI) / 180;
  const handX = CENTER + Math.cos(handRad) * handRadius;
  const handY = CENTER + Math.sin(handRad) * handRadius;

  return (
    <>
      <button
        type="button"
        data-clock-trigger="true"
        data-no-drag="true"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        aria-label={ariaLabel}
        className={`font-mono-tabular inline-flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus:border-blue-500 focus:outline-none ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-2 text-xs'
        } ${value ? 'text-slate-900' : 'text-slate-400'} ${className}`}
      >
        <span>{value || placeholder}</span>
        {!hideIcon && (
          <Clock
            className={
              compact ? 'h-3 w-3 shrink-0 text-slate-400' : 'h-3.5 w-3.5 shrink-0 text-slate-400'
            }
          />
        )}
      </button>

      {open &&
        createPortal(
          <div
            data-clock-popover="true"
            data-day-popover="true"
            data-week-popover="true"
            data-no-drag="true"
            className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) {
                commitAndClose(draftHourRef.current, draftMinuteRef.current);
              }
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              data-clock-popover="true"
              data-day-popover="true"
              data-week-popover="true"
              data-no-drag="true"
              style={dragStyle}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl select-none"
            >
              {/* Header with clickable Hour / Minute digital readout */}
              <div
                onPointerDown={onDragHandlePointerDown}
                className="cursor-grab touch-none border-b border-slate-100 bg-slate-50/80 px-4 py-3 active:cursor-grabbing"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <GripHorizontal className="h-3.5 w-3.5 text-slate-400" />
                    <span>{mode === 'hour' ? 'Stunde wählen' : 'Minute wählen'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                    aria-label="Abbrechen"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMode('hour')}
                    className={`font-mono-tabular rounded-xl px-3.5 py-1.5 text-2xl font-bold transition-colors ${
                      mode === 'hour'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {pad2(draftHour)}
                  </button>
                  <span className="font-mono-tabular text-2xl font-bold text-slate-400">:</span>
                  <button
                    type="button"
                    onClick={() => setMode('minute')}
                    className={`font-mono-tabular rounded-xl px-3.5 py-1.5 text-2xl font-bold transition-colors ${
                      mode === 'minute'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {pad2(draftMinute)}
                  </button>
                </div>
              </div>

              {/* Circular Analog Dial */}
              <div className="flex flex-col items-center p-4">
                <div
                  ref={dialRef}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    draggingRef.current = true;
                    updateFromPointer(e.clientX, e.clientY);
                  }}
                  className="relative touch-none rounded-full bg-slate-100/90"
                  style={{width: DIAL_SIZE, height: DIAL_SIZE}}
                >
                  {/* Clock Hand SVG */}
                  <svg
                    width={DIAL_SIZE}
                    height={DIAL_SIZE}
                    className="pointer-events-none absolute inset-0"
                  >
                    {/* Subtle minute ticks in minute mode */}
                    {mode === 'minute' &&
                      Array.from({length: 60}, (_, m) => {
                        const rad = ((m * 6 - 90) * Math.PI) / 180;
                        const rOuter = DIAL_SIZE / 2 - 6;
                        const rInner = m % 5 === 0 ? rOuter - 7 : rOuter - 3;
                        return (
                          <line
                            key={m}
                            x1={CENTER + Math.cos(rad) * rInner}
                            y1={CENTER + Math.sin(rad) * rInner}
                            x2={CENTER + Math.cos(rad) * rOuter}
                            y2={CENTER + Math.sin(rad) * rOuter}
                            stroke={m % 5 === 0 ? '#94A3B8' : '#CBD5E1'}
                            strokeWidth={m % 5 === 0 ? 1.5 : 1}
                          />
                        );
                      })}

                    {/* Hand line */}
                    <line
                      x1={CENTER}
                      y1={CENTER}
                      x2={handX}
                      y2={handY}
                      stroke="#0F172A"
                      strokeWidth={2}
                    />
                    {/* Center pivot */}
                    <circle cx={CENTER} cy={CENTER} r={4} fill="#0F172A" />
                    {/* Active tip circle */}
                    <circle cx={handX} cy={handY} r={17} fill="#0F172A" />
                    {mode === 'minute' && draftMinute % 5 !== 0 && (
                      <circle cx={handX} cy={handY} r={3} fill="#FFFFFF" />
                    )}
                  </svg>

                  {/* Numbers */}
                  {mode === 'hour' ? (
                    <>
                      {outerHours.map((h) => {
                        const rad = ((h * 30 - 90) * Math.PI) / 180;
                        const x = CENTER + Math.cos(rad) * OUTER_RADIUS;
                        const y = CENTER + Math.sin(rad) * OUTER_RADIUS;
                        const active = draftHour === h;
                        return (
                          <span
                            key={h}
                            className={`font-mono-tabular pointer-events-none absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-semibold ${
                              active ? 'text-white' : 'text-slate-800'
                            }`}
                            style={{left: x, top: y}}
                          >
                            {pad2(h)}
                          </span>
                        );
                      })}
                      {innerHours.map((h) => {
                        const rad = (((h - 12) * 30 - 90) * Math.PI) / 180;
                        const x = CENTER + Math.cos(rad) * INNER_RADIUS;
                        const y = CENTER + Math.sin(rad) * INNER_RADIUS;
                        const active = draftHour === h;
                        return (
                          <span
                            key={h}
                            className={`font-mono-tabular pointer-events-none absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-medium ${
                              active ? 'text-white' : 'text-slate-500'
                            }`}
                            style={{left: x, top: y}}
                          >
                            {pad2(h)}
                          </span>
                        );
                      })}
                    </>
                  ) : (
                    minuteLabels.map((m) => {
                      const rad = ((m * 6 - 90) * Math.PI) / 180;
                      const x = CENTER + Math.cos(rad) * OUTER_RADIUS;
                      const y = CENTER + Math.sin(rad) * OUTER_RADIUS;
                      const active = draftMinute === m;
                      return (
                        <span
                          key={m}
                          className={`font-mono-tabular pointer-events-none absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-semibold ${
                            active ? 'text-white' : 'text-slate-800'
                          }`}
                          style={{left: x, top: y}}
                        >
                          {pad2(m)}
                        </span>
                      );
                    })
                  )}
                </div>

                {/* Footer actions */}
                <div className="mt-3 flex w-full items-center justify-between gap-2">
                  {allowEmpty ? (
                    <button
                      type="button"
                      onClick={() => {
                        onChange('');
                        setOpen(false);
                      }}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      Leeren
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      {mode === 'hour' ? 'Außen 00–11 · Innen 12–23' : 'Minuten ziehen oder tippen'}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => commitAndClose(draftHour, draftMinute)}
                    className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Übernehmen
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
