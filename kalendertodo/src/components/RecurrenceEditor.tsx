import React from 'react';
import type {RecurrenceFreq, RecurrenceRule} from '../types/planner';

interface RecurrenceEditorProps {
  value: RecurrenceRule | null;
  onChange: (rule: RecurrenceRule | null) => void;
  defaultWeekday?: number; // 0..6
}

const WEEKDAY_OPTIONS = [
  {value: 1, label: 'Mo'},
  {value: 2, label: 'Di'},
  {value: 3, label: 'Mi'},
  {value: 4, label: 'Do'},
  {value: 5, label: 'Fr'},
  {value: 6, label: 'Sa'},
  {value: 0, label: 'So'},
];

export const RecurrenceEditor: React.FC<RecurrenceEditorProps> = ({
  value,
  onChange,
  defaultWeekday = 1,
}) => {
  const freq: RecurrenceFreq | 'none' = value ? value.freq : 'none';

  const handleFreqChange = (nextFreq: RecurrenceFreq | 'none') => {
    if (nextFreq === 'none') {
      onChange(null);
      return;
    }
    onChange({
      freq: nextFreq,
      interval: value?.interval || 1,
      weekdays:
        nextFreq === 'weekly'
          ? value?.weekdays && value.weekdays.length > 0
            ? value.weekdays
            : [defaultWeekday]
          : undefined,
      until: value?.until || null,
    });
  };

  const toggleWeekday = (day: number) => {
    if (!value) return;
    const current = value.weekdays || [defaultWeekday];
    const exists = current.includes(day);
    const next = exists
      ? current.length > 1
        ? current.filter((d) => d !== day)
        : current
      : [...current, day];
    onChange({...value, weekdays: next});
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            {key: 'none', label: 'Einmalig'},
            {key: 'daily', label: 'Täglich'},
            {key: 'weekly', label: 'Wöchentlich'},
            {key: 'monthly', label: 'Monatlich'},
          ] as const
        ).map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => handleFreqChange(opt.key)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              freq === opt.key
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {value && (
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span>Alle</span>
              <input
                type="number"
                min={1}
                max={52}
                value={value.interval}
                onChange={(e) =>
                  onChange({
                    ...value,
                    interval: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="font-mono-tabular w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
              />
              <span>
                {value.freq === 'daily'
                  ? value.interval === 1
                    ? 'Tag'
                    : 'Tage'
                  : value.freq === 'weekly'
                    ? value.interval === 1
                      ? 'Woche'
                      : 'Wochen'
                    : value.interval === 1
                      ? 'Monat'
                      : 'Monate'}
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span>Bis (optional):</span>
              <input
                type="date"
                value={value.until || ''}
                onChange={(e) => onChange({...value, until: e.target.value || null})}
                className="font-mono-tabular rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
              />
            </label>
          </div>

          {value.freq === 'weekly' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {WEEKDAY_OPTIONS.map((wd) => {
                const selected = (value.weekdays || []).includes(wd.value);
                return (
                  <button
                    key={wd.value}
                    type="button"
                    onClick={() => toggleWeekday(wd.value)}
                    className={`h-8 w-9 rounded-lg text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {wd.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
