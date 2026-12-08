import fs from 'node:fs';
import path from 'node:path';

function loadLocalEnvFallback() {
  const candidates = ['.env.local', '.env'];
  for (const filename of candidates) {
    const fullPath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!process.env[key] && val) {
          process.env[key] = val;
        }
      }
    } catch {
      // Ignore unreadable local env files
    }
  }
}

loadLocalEnvFallback();

const supabaseUrl = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  ''
).replace(/\/+$/, '');

const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  '';

if (!supabaseUrl || !supabaseKey) {
  console.error(
    '[Supabase Keepalive] Fehler: SUPABASE_URL / VITE_SUPABASE_URL oder SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY fehlt.'
  );
  process.exit(1);
}

const headers = {
  apikey: supabaseKey,
  Authorization: `Bearer ${supabaseKey}`,
  'Content-Type': 'application/json',
};

const nowIso = new Date().toISOString();

async function pingSupabase() {
  // Primary: call touch_keepalive_ping RPC on dummy table keepalive_pings
  const rpcUrl = `${supabaseUrl}/rest/v1/rpc/touch_keepalive_ping`;
  const rpcRes = await fetch(rpcUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ping_note: `auto-${nowIso}`}),
  });

  if (rpcRes.ok) {
    const result = await rpcRes.text();
    console.log(
      `[Supabase Keepalive] Dummy-Tabelle aktualisiert um ${nowIso} (HTTP ${rpcRes.status}): ${result}`
    );
    return;
  }

  const rpcErrText = await rpcRes.text();
  console.warn(
    `[Supabase Keepalive] RPC touch_keepalive_ping noch nicht verfügbar (${rpcRes.status}): ${rpcErrText}`
  );

  // Fallback: REST query against keepalive_pings or events so Supabase registers API activity
  const fallbackTargets = [
    `${supabaseUrl}/rest/v1/keepalive_pings?select=id,pinged_at&limit=1`,
    `${supabaseUrl}/rest/v1/events?select=id&limit=1`,
  ];

  for (const target of fallbackTargets) {
    const res = await fetch(target, {method: 'GET', headers});
    if (res.ok) {
      console.log(
        `[Supabase Keepalive] Fallback-Ping erfolgreich um ${nowIso} (${target}, HTTP ${res.status})`
      );
      return;
    }
  }

  throw new Error(
    `[Supabase Keepalive] Alle Ping-Versuche fehlgeschlagen (letzter RPC-Status: ${rpcRes.status}).`
  );
}

pingSupabase().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
