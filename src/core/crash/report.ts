/**
 * Crash reports, off by default. A report is kept on this device until the listener reads
 * it; nothing is sent unless they open it on GitHub themselves.
 */
export interface CrashReport { at: number; message: string; stack: string }

const KEY = 'malice.crashes';
const MAX = 5;
const MAX_STACK = 3000;

/** Removes what could identify someone: names in paths, addresses, IDs, links and long tokens. */
export function redact(text: string): string {
  return text
    .replace(/((?:\/Users|\/home|[A-Z]:\\Users)[\\/])[^\\/\s:"')]+/giu, '$1user')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu, '[email]')
    // Links keep only where they point; song, playlist and account IDs are in the rest.
    .replace(/\b((?:https?|wss?|tauri|asset|blob):(?:\/\/)?)([^\s"'()<>]+)/giu, (_, scheme: string, rest: string) => {
      const file = /\/([\w.-]+\.(?:js|tsx?|css))(?:\?[^:\s]*)?(:\d+:\d+)?$/u.exec(rest);
      return file ? `${scheme}…/${file[1]}${file[2] ?? ''}` : `${scheme}[link]`;
    })
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/gu, '[address]')
    .replace(/\b(yt|jf|local):[\w-]+/gu, '$1:[id]')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{24,}\b/gu, '[token]')
    .replace(/(["'])(?:(?!\1).){40,}\1/gu, '$1[text]$1');
}

export function getCrashes(): CrashReport[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((entry): entry is CrashReport => typeof entry?.at === 'number'
      && typeof entry.message === 'string' && typeof entry.stack === 'string').slice(-MAX) : [];
  } catch { return []; }
}

export function saveCrash(error: unknown, at = Date.now()): void {
  const message = redact(error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 300);
  const stack = redact(error instanceof Error ? error.stack ?? '' : '').slice(0, MAX_STACK);
  const others = getCrashes().filter((entry) => entry.message !== message);
  try { localStorage.setItem(KEY, JSON.stringify([...others, { at, message, stack }].slice(-MAX))); } catch { /* full */ }
}

export function clearCrashes(): void {
  try { localStorage.removeItem(KEY); } catch { /* nothing kept */ }
}

/** Exactly what the listener sees, and all that would be sent. */
export function reportText(crashes: CrashReport[], version: string | null, system: string): string {
  return [`Malice ${version ?? 'unknown'} · ${system}`, ...crashes.map((crash) => (
    `${new Date(crash.at).toISOString().slice(0, 16)}Z\n${crash.message}${crash.stack ? `\n${crash.stack}` : ''}`))].join('\n\n');
}

/** Only the kind of system, without the browser's detailed identification. */
export function systemName(agent: string): string {
  return /Windows/u.test(agent) ? 'Windows' : /Mac/u.test(agent) ? 'macOS' : /Linux/u.test(agent) ? 'Linux' : 'Other';
}

const ISSUES = 'https://github.com/justinthebergejr/malice/issues/new';
/** GitHub's prefilled issue form; long reports are cut to what a link can carry. */
export function issueUrl(text: string): string {
  const url = new URL(ISSUES);
  url.searchParams.set('title', `Crash: ${(text.split('\n')[3] ?? '').slice(0, 100)}`);
  url.searchParams.set('body', `\`\`\`\n${text.slice(0, 4000)}\n\`\`\``);
  return url.toString();
}
