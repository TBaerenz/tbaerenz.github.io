import React, {useState} from 'react';
import {Check, LogOut, Moon, Pencil, Plus, Sun, Trash2} from 'lucide-react';
import type {Category} from '../types/planner';
import {computeEventTheme} from '../utils/color';
import {ColorWheel} from './ColorWheel';
import {PWAInstallButton} from './PWAInstallButton';

interface SettingsViewProps {
  userEmail: string;
  darkMode: boolean;
  onToggleDarkMode: (enabled: boolean) => Promise<void> | void;
  categories: Category[];
  onCreateCategory: (name: string, color: string) => Promise<void>;
  onUpdateCategory: (id: string, name: string, color: string) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  userEmail,
  darkMode,
  onToggleDarkMode,
  categories,
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
  onSignOut,
}) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#2563EB');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const previewTheme = computeEventTheme(color);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      if (editingId) {
        await onUpdateCategory(editingId, name.trim(), color);
        setEditingId(null);
      } else {
        await onCreateCategory(name.trim(), color);
      }
      setName('');
      setColor('#2563EB');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50">
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 pb-24 sm:px-6">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Einstellungen &amp; Kategorien
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Passe das Erscheinungsbild an und lege Kategorien samt Hauptfarben fest.
          </p>
        </div>

        {/* Appearance / Dark Mode Setting */}
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              {darkMode ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">Dark Mode</div>
              <div className="text-xs text-slate-500">
                Dunkles Design aktivieren (wird in deinem Konto gespeichert)
              </div>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={darkMode}
            aria-label="Dark Mode umschalten"
            onClick={() => void onToggleDarkMode(!darkMode)}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
              darkMode
                ? 'border-blue-500 bg-blue-600'
                : 'border-slate-300 bg-slate-200'
            }`}
          >
            <span
              style={{backgroundColor: '#FFFFFF'}}
              className={`inline-block h-5 w-5 transform rounded-full shadow-sm transition-transform ${
                darkMode ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Category Editor + Color Wheel */}
        <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-6 md:grid-cols-[1fr_auto]">
          <form onSubmit={handleSubmit} className="flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {editingId ? 'Kategorie bearbeiten' : 'Neue Kategorie'}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="z. B. Uni, Arbeit, Sport"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
                />
              </div>

              {/* Live Contrast Preview */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-500">
                  Automatische Farbvorschau
                </span>
                <div className="flex flex-wrap gap-2.5">
                  <div
                    className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
                    style={{
                      backgroundColor: previewTheme.surfaceBg,
                      borderColor: previewTheme.surfaceBorder,
                      color: previewTheme.surfaceText,
                    }}
                  >
                    Termin-Hauptfarbe
                  </div>
                  <div
                    className="rounded-lg border px-3 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: previewTheme.lightBg,
                      borderColor: previewTheme.lightBorder,
                      color: previewTheme.lightText,
                    }}
                  >
                    To-Do / Anhang (heller)
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                disabled={!name.trim() || saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {editingId ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                <span>{editingId ? 'Speichern' : 'Kategorie anlegen'}</span>
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setName('');
                    setColor('#2563EB');
                  }}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Abbrechen
                </button>
              )}
            </div>
          </form>

          <div className="flex items-center justify-center border-t border-slate-100 pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
            <ColorWheel value={color} onChange={setColor} size={172} />
          </div>
        </div>

        {/* Saved Categories List */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Deine Kategorien ({categories.length})
            </h3>
          </div>
          {categories.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">
              Noch keine Kategorien angelegt. Oben kannst du deine erste Kategorie erstellen.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {categories.map((cat) => {
                const theme = computeEventTheme(cat.color);
                return (
                  <li
                    key={cat.id}
                    className="flex items-center justify-between gap-4 px-5 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="h-5 w-5 rounded-md border"
                        style={{
                          backgroundColor: theme.surfaceBg,
                          borderColor: theme.surfaceBorder,
                        }}
                      />
                      <span
                        className="h-5 w-5 rounded-md border"
                        style={{
                          backgroundColor: theme.lightBg,
                          borderColor: theme.lightBorder,
                        }}
                        title="Automatische To-Do-Farbe"
                      />
                      <span className="text-sm font-medium text-slate-900">
                        {cat.name}
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {cat.color}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(cat.id);
                          setName(cat.name);
                          setColor(cat.color);
                        }}
                        className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        title="Bearbeiten"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCategory(cat.id)}
                        className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Löschen"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Account & PWA Install */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <div className="text-xs font-medium text-slate-500">Angemeldetes Konto</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-900">{userEmail}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              <span>Abmelden</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
