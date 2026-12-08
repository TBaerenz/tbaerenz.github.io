import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const shouldWrite = args.includes('--write-file') || args.includes('--write');
const fileArgIdx = args.indexOf('--file');
const targetFile =
  fileArgIdx !== -1 && args[fileArgIdx + 1]
    ? args[fileArgIdx + 1]
    : '.github/keepalive.txt';

const nowIso = new Date().toISOString();
console.log(`[GitHub Keepalive] Aktivitäts-Zeitstempel: ${nowIso}`);

if (shouldWrite) {
  const resolved = path.resolve(process.cwd(), targetFile);
  fs.mkdirSync(path.dirname(resolved), {recursive: true});
  fs.writeFileSync(resolved, `KalenderToDo GitHub Keepalive: ${nowIso}\n`, 'utf8');
  console.log(`[GitHub Keepalive] Datei aktualisiert: ${resolved}`);
}
