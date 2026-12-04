import React, {useEffect, useRef, useState} from 'react';
import {clamp, hexToHsl, hslToHex} from '../utils/color';

interface ColorWheelProps {
  value: string;
  onChange: (hex: string) => void;
  size?: number;
}

export const ColorWheel: React.FC<ColorWheelProps> = ({value, onChange, size = 168}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const hsl = hexToHsl(value);
  const [lightness, setLightness] = useState<number>(clamp(hsl.l, 25, 72));

  useEffect(() => {
    const parsed = hexToHsl(value);
    setLightness(clamp(parsed.l, 25, 72));
  }, [value]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 4;

    const img = ctx.createImageData(size * dpr, size * dpr);
    const data = img.data;

    for (let py = 0; py < size * dpr; py++) {
      for (let px = 0; px < size * dpr; px++) {
        const x = px / dpr - cx;
        const y = py / dpr - cy;
        const dist = Math.sqrt(x * x + y * y);
        const idx = (py * size * dpr + px) * 4;

        if (dist <= radius) {
          let angle = (Math.atan2(y, x) * 180) / Math.PI;
          if (angle < 0) angle += 360;
          const sat = clamp((dist / radius) * 100, 0, 100);
          const hex = hslToHex(angle, sat, lightness);
          const r = parseInt(hex.slice(1, 3), 16);
          const g = parseInt(hex.slice(3, 5), 16);
          const b = parseInt(hex.slice(5, 7), 16);

          // Anti-aliased edge
          const alpha = dist > radius - 1.2 ? Math.max(0, (radius - dist) / 1.2) * 255 : 255;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = Math.round(alpha);
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [size, lightness]);

  const pickColorAtPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const radius = rect.width / 2 - 4;
    const dx = clientX - rect.left - cx;
    const dy = clientY - rect.top - cy;
    const dist = Math.min(radius, Math.sqrt(dx * dx + dy * dy));
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 360;
    const sat = clamp((dist / radius) * 100, 8, 100);
    onChange(hslToHex(angle, sat, lightness));
  };

  // Marker coordinates
  const radius = size / 2 - 4;
  const markerRad = (hsl.h * Math.PI) / 180;
  const markerDist = (clamp(hsl.s, 0, 100) / 100) * radius;
  const markerX = size / 2 + Math.cos(markerRad) * markerDist;
  const markerY = size / 2 + Math.sin(markerRad) * markerDist;

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative select-none touch-none" style={{width: size, height: size}}>
        <canvas
          ref={canvasRef}
          style={{width: size, height: size}}
          className="cursor-crosshair rounded-full"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            draggingRef.current = true;
            pickColorAtPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) {
              pickColorAtPointer(e.clientX, e.clientY);
            }
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
        />
        <div
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md ring-1 ring-slate-900/25"
          style={{left: markerX, top: markerY, backgroundColor: value}}
        />
      </div>

      <div className="flex w-full max-w-[180px] items-center gap-2.5">
        <span className="text-[11px] font-medium text-slate-500">Helligkeit</span>
        <input
          type="range"
          min={28}
          max={70}
          value={lightness}
          onChange={(e) => {
            const nextL = Number(e.target.value);
            setLightness(nextL);
            onChange(hslToHex(hsl.h, hsl.s, nextL));
          }}
          className="h-1.5 flex-1 cursor-pointer accent-slate-900"
          aria-label="Farbhelligkeit"
        />
      </div>

      <div className="flex items-center gap-2">
        <span
          className="h-4 w-4 rounded border border-slate-200"
          style={{backgroundColor: value}}
        />
        <span className="font-mono-tabular text-xs font-medium text-slate-600">
          {value.toUpperCase()}
        </span>
      </div>
    </div>
  );
};
