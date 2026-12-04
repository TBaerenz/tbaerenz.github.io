import React from 'react';
import {AlertCircle, CheckCircle2, Lock, LogIn} from 'lucide-react';
import {ALLOWED_EMAIL} from '../lib/supabase';
import {PWAInstallButton} from './PWAInstallButton';

interface AuthGateProps {
  isConfigured: boolean;
  authLoading: boolean;
  authError: string | null;
  onSignInWithGoogle: () => Promise<void>;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  isConfigured,
  authLoading,
  authError,
  onSignInWithGoogle,
}) => {
  if (!isConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">KalenderToDo</h1>
            <PWAInstallButton compact />
          </div>

          <p className="mt-2 text-sm text-slate-600">
            Dein Planer ist bereit für die Verbindung mit deinem Supabase-Projekt und GitHub Pages.
          </p>

          <div className="mt-6 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-700">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <div>
                <div className="font-semibold text-slate-900">
                  1. Supabase-Datenbank &amp; Storage anlegen
                </div>
                <div className="mt-0.5 text-slate-600">
                  Führe die Datei <code className="font-mono-tabular font-semibold">supabase/schema.sql</code> einmal im Supabase SQL-Editor aus (legt Tabellen, private Anhänge und deine E-Mail-Whitelist an).
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <div>
                <div className="font-semibold text-slate-900">
                  2. Google-Login in Supabase aktivieren
                </div>
                <div className="mt-0.5 text-slate-600">
                  Unter Authentication → Providers → Google aktivieren und deine GitHub-Pages-URL als Redirect-URL eintragen.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <div>
                <div className="font-semibold text-slate-900">
                  3. Umgebungsvariablen setzen
                </div>
                <div className="mt-0.5 text-slate-600">
                  Trage <code className="font-mono-tabular font-semibold">VITE_SUPABASE_URL</code>,{' '}
                  <code className="font-mono-tabular font-semibold">VITE_SUPABASE_ANON_KEY</code> und{' '}
                  <code className="font-mono-tabular font-semibold">VITE_ALLOWED_EMAIL</code> in deine <code className="font-mono-tabular">.env</code> bzw. GitHub Repository Secrets ein.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">KalenderToDo</h1>
          <PWAInstallButton compact />
        </div>

        <p className="mt-2 text-sm text-slate-600">
          Privater Wochen- und Tagesplaner mit Timeblocking, Unterbereichen und datumsgenauen To-Dos.
        </p>

        {authError && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{authError}</span>
          </div>
        )}

        <button
          type="button"
          disabled={authLoading}
          onClick={onSignInWithGoogle}
          className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" />
          <span>{authLoading ? 'Sitzung wird geprüft...' : 'Mit Google anmelden'}</span>
        </button>

        {ALLOWED_EMAIL && (
          <div className="mt-4 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <Lock className="h-3.5 w-3.5" />
            <span>Testphase geschützt für {ALLOWED_EMAIL}</span>
          </div>
        )}
      </div>
    </div>
  );
};
