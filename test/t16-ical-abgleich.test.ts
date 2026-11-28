// T16: iCal-Abgleich mit Feed: gleicher Termin, andere Zeit, ohne Termin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABSENDER_PLATZHALTER, gleicheAb, pruefeBeschreibung, type FeedTermin } from '../src/domain/ical-abgleich.js';
import { leseFeed } from '../src/jobs/ical-cache.js';

test('T16 Abgleich ergibt ok, zeit_abweicht und fehlt', () => {
  const feed: FeedTermin[] = [
    { titel: '  Herbstmesse   2026 ', start: '2026-10-24T07:00:00Z', ende: '2026-10-24T15:00:00Z' },
    { titel: 'Stadtlauf – Schicht 1', start: '2026-11-28T08:00:00Z', ende: '2026-11-28T12:00:00Z' },
  ];
  assert.equal(gleicheAb('herbstmesse 2026', '2026-10-24T07:00:00Z', '2026-10-24T15:00:00Z', feed).status, 'ok');
  assert.equal(gleicheAb('Stadtlauf – Schicht 1', '2026-11-28T08:00:00Z', '2026-11-28T13:00:00Z', feed).status, 'zeit_abweicht');
  assert.equal(gleicheAb('slowUp', '2026-11-28T08:00:00Z', '2026-11-28T13:00:00Z', feed).status, 'fehlt');
  assert.equal(gleicheAb('slowUp', '2026-11-28T08:00:00Z', '2026-11-28T13:00:00Z', null).status, 'unbekannt');
});

test('T16 Feed aus iCal-Text lesen', () => {
  const text = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:1@clubdesk', 'DTSTART:20261024T070000Z', 'DTEND:20261024T150000Z',
    'SUMMARY:Herbstmesse 2026', 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
  const termine = leseFeed(text);
  assert.deepEqual(termine, [{ titel: 'Herbstmesse 2026', start: '2026-10-24T07:00:00Z', ende: '2026-10-24T15:00:00Z' }]);
});

test('T16 Titel «Einsatz» genügt, Termin über mehrere Tage, anderer Titel zur gleichen Zeit', () => {
  const feed: FeedTermin[] = [
    { titel: 'Basler Fasnacht', start: '2027-02-15T12:00:00Z', ende: '2027-02-17T20:00:00Z' },
    { titel: 'Tattoo Parking', start: '2027-08-17T15:00:00Z', ende: '2027-08-17T20:00:00Z' },
  ];
  // Der Termin «Basler Fasnacht» umfasst die Schicht am Dienstag.
  const r = gleicheAb(['Basler Fasnacht – Dienstag', 'Basler Fasnacht'], '2027-02-16T12:00:00Z', '2027-02-16T20:00:00Z', feed);
  assert.equal(r.status, 'ok');
  // Der Hauptname allein darf keinen längeren Termin umfassen.
  assert.equal(gleicheAb('Basler Fasnacht', '2027-02-16T12:00:00Z', '2027-02-16T20:00:00Z', feed).status, 'zeit_abweicht');
  const t = gleicheAb(['Basel Tattoo Parking'], '2027-08-17T15:00:00Z', '2027-08-17T20:00:00Z', feed);
  assert.equal(t.status, 'titel_abweicht');
  assert.equal(t.termin?.titel, 'Tattoo Parking');
  const f = gleicheAb(['slowUp'], '2027-08-17T08:00:00Z', '2027-08-17T10:00:00Z', feed);
  assert.equal(f.status, 'fehlt');
  assert.deepEqual(f.amTag?.map((x) => x.titel), ['Tattoo Parking']);
  assert.equal(gleicheAb('x', '2027-08-17T08:00:00Z', '2027-08-17T10:00:00Z', null).grund, 'kein_feed');
});

test('T16 Beschreibung: tolerant gegen Leerzeichen, HTML, Tabelle und Absender', () => {
  const erwartet = `Anmerkung\nAntreten: Mo 15.02.2027, 13:00, Clarastrasse\nTenue: Uniform\nGruss\n${ABSENDER_PLATZHALTER}`;
  const clubdesk = '<p>Anmerkung</p><table><tr><td>Antreten</td><td>Mo 15.02.2027,&nbsp;13:00, Clarastrasse</td></tr><tr><td>Tenue</td><td>Uniform</td></tr></table><p>Gruss<br>Wm Hans Muster</p>';
  assert.equal(pruefeBeschreibung(erwartet, clubdesk), null);
  assert.deepEqual(pruefeBeschreibung(erwartet, clubdesk.replace('Uniform', 'Zivil')), ['Tenue: Uniform']);
  assert.deepEqual(pruefeBeschreibung(erwartet, undefined)?.length, 3);
  const termine = leseFeed(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:2', 'DTSTART:20270215T120000Z', 'DTEND:20270215T200000Z', 'SUMMARY:A',
    'DESCRIPTION:Zeile 1\\nZeile 2', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'));
  assert.equal(termine[0].beschreibung, 'Zeile 1\nZeile 2');
});
