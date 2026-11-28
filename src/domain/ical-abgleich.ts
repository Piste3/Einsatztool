// Abgleich der Schichten mit dem iCal-Feed von Clubdesk (17.4).
// Der Stand liegt im Speicher. Der Job ical-cache.ts füllt ihn.
import { lokalesDatum } from './zeit.js';

export interface FeedTermin {
  titel: string;
  start: string; // UTC ISO
  ende: string; // UTC ISO
}

export type AbgleichStatus = 'ok' | 'zeit_abweicht' | 'titel_abweicht' | 'fehlt' | 'unbekannt';

export interface AbgleichErgebnis {
  status: AbgleichStatus;
  termin?: FeedTermin;
  /** Was das Tool in Clubdesk sucht: Titel (erster = Hauptname) und Zeiten der Schicht. */
  gesucht?: { titel: string[]; start: string; ende: string };
  /** Grund bei «unbekannt»: Schicht vorbei oder kein Feed. */
  grund?: 'vorbei' | 'kein_feed';
  /** Bei «fehlt»: Termine in Clubdesk am selben Tag (Hilfe für die Fehlersuche). */
  amTag?: FeedTermin[];
}

/** Braucht diese Schicht eine Änderung in Clubdesk? (Liste «Zu tun», Wunsch Yann 28.11.2026) */
export function clubdeskAnpassen(a: AbgleichErgebnis): boolean {
  return a.status === 'fehlt' || a.status === 'zeit_abweicht' || a.status === 'titel_abweicht';
}

interface FeedStand {
  termine: FeedTermin[] | null;
  geladenAm: string | null;
  fehlerSeit: string | null;
  fehler: string | null;
}

const stand: FeedStand = { termine: null, geladenAm: null, fehlerSeit: null, fehler: null };

export function feedStand(): Readonly<FeedStand> {
  return stand;
}

export function setzeFeed(termine: FeedTermin[], zeit: string): void {
  stand.termine = termine;
  stand.geladenAm = zeit;
  stand.fehlerSeit = null;
  stand.fehler = null;
}

/** Regel 17.4.2: Schlägt das Holen fehl, bleibt der alte Stand. */
export function setzeFeedFehler(meldung: string, zeit: string): void {
  if (!stand.fehlerSeit) stand.fehlerSeit = zeit;
  stand.fehler = meldung;
}

export function leereFeed(): void {
  stand.termine = null;
  stand.geladenAm = null;
  stand.fehlerSeit = null;
  stand.fehler = null;
}

/** Regel 17.4.4: Leerzeichen am Rand weg, mehrfache Leerzeichen zu einem, Kleinschreibung. */
export function normalisiereTitel(t: string): string {
  return t.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Regel 17.4.4 und 17.4.5: Termin mit gleichem Titel suchen. Bei mehreren Treffern gilt der
 * Treffer mit gleichem Starttag. Ergebnis ok, zeit_abweicht oder fehlt.
 * Seit 28.11.2026 (Wunsch Yann): Mehrere Titel sind erlaubt (z. B. «Einsatz – Schicht» und «Einsatz»).
 * Ohne Treffer beim Titel, aber mit einem Termin zur gleichen Zeit: titel_abweicht.
 */
export function gleicheAb(titel: string | string[], start: string, ende: string, termine: FeedTermin[] | null): AbgleichErgebnis {
  const titelListe = [...new Set((Array.isArray(titel) ? titel : [titel]).filter((t) => t.trim()))];
  const gesucht = { titel: titelListe, start, ende };
  if (!termine) return { status: 'unbekannt', gesucht, grund: 'kein_feed' };
  const tag = lokalesDatum(start);
  const gleicheZeit = (t: FeedTermin) =>
    new Date(t.start).getTime() === new Date(start).getTime() && new Date(t.ende).getTime() === new Date(ende).getTime();
  const umfasst = (t: FeedTermin) =>
    new Date(t.start).getTime() <= new Date(start).getTime() && new Date(t.ende).getTime() >= new Date(ende).getTime();
  for (const [i, ti] of titelListe.entries()) {
    const n = normalisiereTitel(ti);
    const treffer = termine.filter((t) => normalisiereTitel(t.titel) === n);
    if (!treffer.length) continue;
    // Ein Termin nur mit dem Namen des Einsatzes darf mehrere Schichten umfassen (z. B. mehrere Tage).
    const ganz = i > 0 ? treffer.find(umfasst) : undefined;
    if (ganz) return { status: 'ok', termin: ganz, gesucht };
    // Gleicher Titel an einem anderen Tag zählt nur, wenn es keinen besseren Titel gibt.
    const amTag = treffer.filter((t) => lokalesDatum(t.start) === tag);
    const gewaehlt = amTag.find(gleicheZeit) ?? amTag[0];
    if (gewaehlt) return { status: gleicheZeit(gewaehlt) ? 'ok' : 'zeit_abweicht', termin: gewaehlt, gesucht };
  }
  for (const ti of titelListe) {
    const n = normalisiereTitel(ti);
    const treffer = termine.find((t) => normalisiereTitel(t.titel) === n);
    if (treffer) return { status: 'zeit_abweicht', termin: treffer, gesucht };
  }
  const zeitGleich = termine.find(gleicheZeit);
  if (zeitGleich) return { status: 'titel_abweicht', termin: zeitGleich, gesucht };
  return { status: 'fehlt', gesucht, amTag: termine.filter((t) => lokalesDatum(t.start) === tag).slice(0, 5) };
}

/** Abgleich mit dem aktuellen Stand im Speicher. */
export function abgleichFuerSchicht(titel: string | string[], start: string, ende: string): AbgleichErgebnis {
  return gleicheAb(titel, start, ende, stand.termine);
}
