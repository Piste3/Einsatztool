// T57: Knopf «Feed jetzt laden» in Admin › Einstellungen › Clubdesk (Wunsch Yann 28.11.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leseEnvDatei } from '../src/config.js';
import { feedStand, leereFeed, setzeFeed } from '../src/domain/ical-abgleich.js';
import { clubdeskText, leseAbgleichOptionen } from '../src/domain/clubdesk-text.js';
import { erstelleQuelle } from '../src/domain/konfiguration.js';
import { feedAdresse } from '../src/jobs/ical-cache.js';
import { einsatz, inTagen, neueDatenbank } from './hilfe.js';
import { anmelden, starteApp } from './web-hilfe.js';

const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:1@clubdesk', 'DTSTART:20270215T120000Z', 'DTEND:20270215T200000Z',
  'SUMMARY:Montag', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

test('T57a webcal:// wird https://', () => {
  assert.equal(feedAdresse(' webcal://calendar.clubdesk.com/a/basic.ics'), 'https://calendar.clubdesk.com/a/basic.ics');
  assert.equal(feedAdresse('https://x.ch/a.ics'), 'https://x.ch/a.ics');
});

test('T57b Feed jetzt laden: Anzahl oder Fehler, nur Admin', async () => {
  leereFeed();
  const t = await neueDatenbank();
  const ordner = mkdtempSync(join(tmpdir(), 'ep-ical-'));
  const pfad = join(ordner, 'einsatzplaner.env');
  writeFileSync(pfad, 'CLUBDESK_ICAL_URL=https://calendar.clubdesk.com/test/basic.ics\n');
  const konfigQuelle = erstelleQuelle(pfad, leseEnvDatei(readFileSync(pfad, 'utf8')), new Set());
  const abrufe: string[] = [];
  let antwort = new Response(ICS, { status: 200 });
  const icalFetch = (async (url: string | URL | Request) => {
    abrufe.push(String(url));
    return antwort;
  }) as typeof fetch;
  const app = await starteApp(t.db, {}, { konfigQuelle, icalFetch });
  try {
    const admin = await anmelden(t.db, 'admin');
    const aufgebot = await anmelden(t.db, 'aufgebot');
    const laden = (b: { cookie: string; csrf: string }) => fetch(`${app.url}/admin/konfiguration/ical-laden`, {
      method: 'POST', redirect: 'manual',
      headers: { cookie: b.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: b.csrf }),
    });
    const seite = async () => (await fetch(`${app.url}/admin/einstellungen/clubdesk`, { headers: { cookie: admin.cookie } })).text();

    assert.match(await seite(), /Feed jetzt laden/);
    assert.match(await seite(), /noch nicht geladen/);
    assert.equal((await laden(aufgebot)).status, 403);
    assert.equal(abrufe.length, 0);

    const r = await laden(admin);
    assert.equal(r.status, 303);
    assert.deepEqual(abrufe, ['https://calendar.clubdesk.com/test/basic.ics']);
    assert.equal(feedStand().termine?.length, 1);
    assert.match(await seite(), /Zuletzt geladen .*: 1 Termine/);

    // Fehler: Der alte Stand bleibt, die Seite zeigt den Fehler.
    antwort = new Response('nein', { status: 404 });
    await laden(admin);
    assert.equal(feedStand().termine?.length, 1);
    assert.match(await seite(), /Letzter Versuch fehlgeschlagen: HTTP 404/);

    // Spalte «Clubdesk» mit Fenster und «Zu tun» im Einsatz und im Cockpit.
    const { einsatzId } = await einsatz(t.db, 'Stadtlauf', inTagen(5, 8), inTagen(5, 12));
    const hole = async (p: string) => (await fetch(`${app.url}${p}`, { headers: { cookie: admin.cookie } })).text();
    const uebersicht = await hole(`/einsaetze/${einsatzId}`);
    assert.match(uebersicht, /<th><span class="th-mit-knopf">Clubdesk /);
    assert.match(uebersicht, /<span class="tipp"><a class="pille rot pille-link"[^>]*>Fehlt ›<\/a>[\s\S]*?Gesucht[\s\S]*?Stadtlauf/);
    assert.match(uebersicht, /Clubdesk-Termin anpassen\./);
    assert.match(await hole('/'), /Stadtlauf: Clubdesk-Termin anpassen/);
    // Knopf ↻ im Kopf der Spalte: auch für die Aufgebotsstelle, zurück auf den Einsatz.
    assert.match(uebersicht, /action="\/clubdesk\/feed-laden"/);
    antwort = new Response(ICS, { status: 200 });
    const vorher = abrufe.length;
    const r2 = await fetch(`${app.url}/clubdesk/feed-laden`, {
      method: 'POST', redirect: 'manual',
      headers: { cookie: aufgebot.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: aufgebot.csrf, zurueck: `/einsaetze/${einsatzId}` }),
    });
    assert.equal(r2.status, 303);
    assert.equal(r2.headers.get('location'), `/einsaetze/${einsatzId}`);
    assert.equal(abrufe.length, vorher + 1);
    // Beschreibung (Wunsch Yann 28.11.2026): gleich wie «Kopieren» = OK, sonst «Text anders».
    const sid = Number(((await t.db.query('SELECT id FROM schicht WHERE einsatz_id = ?', [einsatzId])) as any)[0][0].id);
    const s = (await t.db.query('SELECT start_zeit, end_zeit FROM schicht WHERE id = ?', [sid]) as any)[0][0];
    const erwartet = await clubdeskText(t.db, sid, { ...leseAbgleichOptionen(), benutzer: { name: 'Test admin', email: 'x@web.kkb.ch' } });
    setzeFeed([{ titel: 'Stadtlauf', start: s.start_zeit, ende: s.end_zeit, beschreibung: erwartet.text.replace(/\n/g, '  ') }], new Date().toISOString());
    const gut = await hole(`/einsaetze/${einsatzId}`);
    assert.match(gut, />✓ OK<\/summary>/);
    assert.doesNotMatch(gut, /Clubdesk-Termin anpassen/);
    setzeFeed([{ titel: 'Stadtlauf', start: s.start_zeit, ende: s.end_zeit, beschreibung: 'Alter Text' }], new Date().toISOString());
    const alt = await hole(`/einsaetze/${einsatzId}`);
    assert.match(alt, />Text anders ›<\/a>[\s\S]*?Fehlt in der Beschreibung/);
    assert.match(alt, /Clubdesk-Termin anpassen\./);
    // Klick auf die Pille: Fenster zum Beheben mit Titel, Text zum Kopieren und Feed neu laden (Wunsch Yann 28.11.2026).
    assert.match(alt, new RegExp(`<a class="pille orange pille-link" href="/schichten/${sid}/clubdesk\\?zurueck=`));
    const fenster = await (await fetch(`${app.url}/schichten/${sid}/clubdesk?zurueck=/einsaetze/${einsatzId}`, { headers: { cookie: aufgebot.cookie, 'x-fragment': '1' } })).text();
    assert.match(fenster, /Die Beschreibung weicht ab/);
    assert.match(fenster, /id="cd_titel" readonly value="Stadtlauf"/);
    assert.match(fenster, /data-kopieren-html="#cd_html"/);
    assert.match(fenster, /action="\/clubdesk\/feed-laden"/);
    assert.doesNotMatch(fenster, /<html/);
    setzeFeed([], new Date().toISOString());
    const fehlt = await (await fetch(`${app.url}/schichten/${sid}/clubdesk`, { headers: { cookie: admin.cookie } })).text();
    assert.match(fehlt, /Der Termin fehlt in Clubdesk/);
    assert.match(fehlt, new RegExp(`href="/schichten/${sid}/ics" download`));

    // Ohne Feed: grau, kein Punkt in «Zu tun».
    leereFeed();
    const ohne = await hole(`/einsaetze/${einsatzId}`);
    assert.match(ohne, /Der Feed von Clubdesk ist nicht geladen/);
    assert.doesNotMatch(ohne, /Clubdesk-Termin anpassen/);
  } finally {
    await app.stopp();
    await t.ende();
    leereFeed();
  }
});
