// Holt den iCal-Feed von Clubdesk beim Start und danach alle 15 Minuten (17.4.1).
import ical from 'node-ical';
import { isoUtc, jetztIso } from '../domain/zeit.js';
import { setzeFeed, setzeFeedFehler, type FeedTermin } from '../domain/ical-abgleich.js';
import { log } from '../log.js';

/** Liest Titel, Start und Ende aller Termine aus einem iCal-Text. */
export function leseFeed(text: string): FeedTermin[] {
  const daten = ical.sync.parseICS(text);
  const termine: FeedTermin[] = [];
  for (const k of Object.values(daten)) {
    if (!k || (k as { type?: string }).type !== 'VEVENT') continue;
    const e = k as unknown as { summary?: unknown; description?: unknown; start?: Date; end?: Date };
    const text = (v: unknown) => (typeof v === 'string' ? v : (v as { val?: string } | undefined)?.val ?? '');
    const titel = text(e.summary);
    const beschreibung = text(e.description);
    if (!(e.start instanceof Date) || Number.isNaN(e.start.getTime())) continue;
    const ende = e.end instanceof Date && !Number.isNaN(e.end.getTime()) ? e.end : e.start;
    termine.push({ titel, start: isoUtc(e.start), ende: isoUtc(ende), ...(beschreibung ? { beschreibung } : {}) });
  }
  return termine;
}

/** Clubdesk zeigt die Adresse oft mit «webcal://». Das Tool holt sie über HTTPS. */
export function feedAdresse(url: string): string {
  return url.trim().replace(/^webcal:\/\//i, 'https://');
}

export interface FeedErgebnis {
  ok: boolean;
  anzahl: number;
  fehler?: string;
}

export async function holeFeed(url: string, f: typeof fetch = fetch): Promise<FeedErgebnis> {
  try {
    const r = await f(feedAdresse(url), { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const termine = leseFeed(await r.text());
    setzeFeed(termine, jetztIso());
    return { ok: true, anzahl: termine.length };
  } catch (e) {
    // Regel 17.4.2: Der alte Stand bleibt.
    setzeFeedFehler((e as Error).message, jetztIso());
    log('warn', `iCal-Feed nicht geladen: ${(e as Error).message}`);
    return { ok: false, anzahl: 0, fehler: (e as Error).message };
  }
}

/** Adresse, die der Job alle 15 Minuten holt. «Feed jetzt laden» setzt sie neu (ohne Neustart). */
let aktuelleUrl = '';

export function setzeFeedUrl(url: string): void {
  aktuelleUrl = url;
}

export function starteIcalCache(url: string): () => void {
  aktuelleUrl = url;
  if (aktuelleUrl) void holeFeed(aktuelleUrl);
  const t = setInterval(() => {
    if (aktuelleUrl) void holeFeed(aktuelleUrl);
  }, 15 * 60 * 1000);
  return () => clearInterval(t);
}
