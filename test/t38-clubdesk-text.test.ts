// T38: Text für den Clubdesk-Termin mit Bausteinen (Wunsch Yann 20.11.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neueDatenbank, einsatz, inTagen, person, rang, zeilen } from './hilfe.js';
import { anmelden, starteApp } from './web-hilfe.js';
import { schreibe } from '../src/db/db.js';
import { bausteinwerte, clubdeskText, fuelleClubdeskVorlage } from '../src/domain/clubdesk-text.js';
import { CLUBDESK_TERMIN, STANDARD_CLUBDESK, ladeVorlage, speichereVorlage } from '../src/domain/vorlagen.js';
import { erzeugeIcs } from '../src/domain/ics.js';
import { ladeSchicht } from '../src/domain/schicht.js';
import { alsHtml, alsText } from '../src/domain/textformat.js';

const O = { baseUrl: 'https://einsatz.example.ch', aufgebotMail: 'aufgebot@kkb.ch' };

test('T38a Eine Zeile mit nur leeren Bausteinen entfällt, Text ohne Baustein bleibt', () => {
  const v = 'Ort: {ort}\nTenue: {tenue}\n\n\n\nFest\n{ort} / {tenue}\n{unbekannt}';
  assert.equal(fuelleClubdeskVorlage(v, { ort: 'Marktplatz', tenue: '' }), 'Ort: Marktplatz\n\nFest\nMarktplatz / \n{unbekannt}');
  assert.equal(fuelleClubdeskVorlage(v, { ort: '', tenue: '' }), 'Fest\n{unbekannt}');
  // Die Zeile mit der Einsatzleitung bleibt immer, auch ohne Wert (Wunsch Yann 24.11.2026).
  assert.equal(fuelleClubdeskVorlage('A\n| EL | EL: {einsatzleitung_telefon} |\nLeitung: {einsatzleitung}', { einsatzleitung: '', einsatzleitung_telefon: '' }), 'A\n| EL | EL:  |\nLeitung:');
});

test('T38b Standardvorlage füllt die Angaben der Schicht aus, gespeicherte Vorlage gilt danach, auch im ICS', async () => {
  const t = await neueDatenbank();
  try {
    const s = await einsatz(t.db, 'Basler Stadtlauf', inTagen(5, 12), inTagen(5, 23), 'Marktplatz');
    await schreibe(t.db, 'UPDATE schicht SET tenue = ?, abtreten_ort = ?, bemerkung_extern = ? WHERE id = ?', ['Ausgang', 'Barfi', 'Pünktlich', s.schichtId]);
    // Standard: Vorlage von Yann (Tabelle mit Antreten, Abtreten, Einsatzleitung, Tenue). Leere Zeilen (Mindestalter) entfallen. Die Einsatzleitung bleibt leer stehen.
    const std = await clubdeskText(t.db, s.schichtId, O);
    assert.equal(std.titel, 'Basler Stadtlauf');
    assert.match(std.text, /^Anmerkung: Das unten/);
    assert.match(std.text, /\nAntreten: \w+, \d\d\.\d\d\.\d{4} \d\d:\d\d, Marktplatz\nAbtreten: \w+, \d\d\.\d\d\.\d{4} \d\d:\d\d, Barfi\nEinsatzleitung: EL:\nTenue: Ausgang\n/);
    assert.match(std.text, /Deine Teilnahme ist definitiv\. .*aufgebot@kkb\.ch/);
    assert.match(std.text, /\nEinsatzleitung: EL:\n/);
    assert.match(std.html, /<td style="[^"]*"><strong>Einsatzleitung<\/strong><\/td><td style="[^"]*">EL:<\/td>/);
    assert.doesNotMatch(std.text, /Mindestalter|\{|\*\*|\[rot\]/);
    assert.match(std.html, /<table class="cd-tabelle" border="1"[^>]*><tbody><tr><td style="[^"]*"><strong>Antreten<\/strong><\/td><td style="[^"]*">/);
    // Wie das Clubdesk-Aufgebot: Arial 10 pt in Absätzen und Zellen, Linien, erste Spalte fest breit (Wunsch Yann 28.11.2026).
    assert.match(std.html, /<td style="border:1px solid #000;padding:8px 5px;vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:10pt;width:135px"><strong>Antreten/);
    assert.match(std.html, /^<p style="font-family:Arial,Helvetica,sans-serif;font-size:10pt"><strong>Anmerkung<\/strong>/);
    assert.doesNotMatch(std.html, /<(p|td)>/);
    assert.match(std.html, /<span class="text-rot" style="color:#e00000">definitiv<\/span>/);
    assert.match(std.html, /<h3 style="[^"]*">Basler Stadtlauf - Basler Stadtlauf<\/h3>/);

    // Abtreten leer («wie Antreten»): Text und Termin zeigen den Ort von Antreten (Wunsch Yann 28.11.2026).
    await schreibe(t.db, 'UPDATE schicht SET abtreten_ort = NULL WHERE id = ?', [s.schichtId]);
    const wieAntreten = await clubdeskText(t.db, s.schichtId, O);
    assert.match(wieAntreten.text, /\nAbtreten: \w+, \d\d\.\d\d\.\d{4} \d\d:\d\d, Marktplatz\n/);
    assert.match(fuelleClubdeskVorlage('Ab {abtreten}', await bausteinwerte(t.db, await ladeSchicht(t.db, s.schichtId), O)), /^Ab Marktplatz$/);
    await schreibe(t.db, 'UPDATE schicht SET abtreten_ort = ? WHERE id = ?', ['Barfi', s.schichtId]);

    // Einsatzleitung und eigene Vorlage.
    const wm = await rang(t.db, 'Wm', 5);
    await person(t.db, 4, { vorname: 'Yann', nachname: 'Wunderle', rang_id: wm, telefon: '079 645 66 76', email: 'yann@web.kkb.ch' });
    await schreibe(
      t.db,
      `INSERT INTO anmeldung (schicht_id, person_id, name_text, status, rolle, kanal, erstellt_am, geaendert_am)
       VALUES (?, 4, 'Yann Wunderle', 'bestaetigt', 'Einsatzleitung', 'telefon', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      [s.schichtId],
    );
    const mitEl = await clubdeskText(t.db, s.schichtId, { ...O, benutzer: { name: 'Admin Test', email: 'YANN@web.kkb.ch' } });
    assert.match(mitEl.text, /\nEinsatzleitung: EL: Wm Yann Wunderle \(079 645 66 76\)\n/);
    assert.match(mitEl.text, /Liebe Grüsse\n\nWm Yann Wunderle\nAufgebotsstelle\naufgebot@kkb\.ch$/);
    // Ohne passende Person: Name aus dem Login.
    assert.match((await clubdeskText(t.db, s.schichtId, { ...O, benutzer: { name: 'Admin Test', email: 'x@y.ch' } })).text, /\n\nAdmin Test\nAufgebotsstelle/);

    await speichereVorlage(t.db, { betreff: '{einsatz}: {datum}', text: 'Antreten {beginn} {ort}\nLeitung: {einsatzleitung}\nAnmelden: {formular}\nRang: {mindestrang}', version: 0 }, null, CLUBDESK_TERMIN);
    const eigen = await clubdeskText(t.db, s.schichtId, O);
    assert.match(eigen.titel, /^Basler Stadtlauf: \d\d\.\d\d\.\d{4}$/);
    assert.match(eigen.text, /^Antreten \d\d:\d\d Marktplatz\nLeitung: Wm Yann Wunderle\nAnmelden: https:\/\/einsatz\.example\.ch\/anmeldung$/);

    // Das ICS übernimmt Titel und Text der Vorlage.
    const ics = erzeugeIcs(await ladeSchicht(t.db, s.schichtId), undefined, eigen).replace(/\r\n /g, '');
    assert.match(ics, /SUMMARY:Basler Stadtlauf: /);
    assert.match(ics, /DESCRIPTION:<div style="[^"]*"><p style="[^"]*">Antreten \d\d:\d\d Marktplatz<br>Leitung: Wm Yann Wunderle/);
    // Ohne HTML (nur Text) bleibt DESCRIPTION reiner Text.
    const nurText = erzeugeIcs(await ladeSchicht(t.db, s.schichtId), undefined, { titel: eigen.titel, text: eigen.text }).replace(/\r\n /g, '');
    assert.match(nurText, /DESCRIPTION:Antreten \d\d:\d\d Marktplatz\\nLeitung: Wm Yann Wunderle/);
    assert.doesNotMatch(nurText, /X-ALT-DESC/);
    // DESCRIPTION und X-ALT-DESC tragen das HTML mit Arial 10 pt und Tabelle (Clubdesk liest nur DESCRIPTION).
    const icsStd = erzeugeIcs(await ladeSchicht(t.db, s.schichtId), undefined, std).replace(/\r\n /g, '');
    assert.match(icsStd, /\r\nX-ALT-DESC;FMTTYPE=text\/html:<!DOCTYPE html><html><body><div style="font-family:Arial\\,Helvetica\\,sans-serif\\;font-size:10pt">.*<table class="cd-tabelle".*<\/body><\/html>\r\n/);
    assert.match(icsStd, /\r\nDESCRIPTION:<div style="font-family:Arial\\,Helvetica\\,sans-serif\\;font-size:10pt"><p style="[^"]*"><strong>Anmerkung<\/strong>.*<table class="cd-tabelle".*<td style="border:1px solid #000[^"]*width:135px"><strong>Antreten<\/strong>.*<\/div>\r\n/);

    // Zeit offen: kein Beginn, «Zeit offen» im Zeittext.
    await schreibe(t.db, 'UPDATE schicht SET zeit_offen = 1 WHERE id = ?', [s.schichtId]);
    const offen = await clubdeskText(t.db, s.schichtId, O);
    assert.match(offen.text, /^Antreten  Marktplatz\n/);
  } finally {
    await t.ende();
  }
});

test('T38d Formatierung: fett, Farbe, Titel, Tabelle, neue Zeile in der Zelle. Text ist maskiert', () => {
  const v = '# Titel <x>\nDu bist **dabei** und [rot]definitiv[/rot] & [blau]froh[/blau].\nZweite Zeile\n\n| **A** | eins \\\\ zwei |\n| **B** | drei \\\\ |\n| nur |\n\nEnde [lila]x[/lila]';
  const h = alsHtml(v);
  assert.match(h, /<span class="text-rot" style="color:#e00000">definitiv<\/span>/);
  const ohneStil = h.replace(/ style="[^"]*"/g, '');
  assert.match(ohneStil, /^<h3>Titel &lt;x&gt;<\/h3>\n<p>Du bist <strong>dabei<\/strong> und <span class="text-rot">definitiv<\/span> &amp; <span class="text-blau">froh<\/span>\.<br>Zweite Zeile<\/p>/);
  assert.match(ohneStil, /<tr><td><strong>A<\/strong><\/td><td>eins<br>zwei<\/td><\/tr><tr><td><strong>B<\/strong><\/td><td>drei<\/td><\/tr><tr><td colspan="2">nur<\/td><\/tr>/);
  assert.match(ohneStil, /<p>Ende \[lila\]x\[\/lila\]<\/p>$/);
  assert.equal(alsText(v), 'Titel <x>\nDu bist dabei und definitiv & froh.\nZweite Zeile\n\nA: eins, zwei\nB: drei\nnur\n\nEnde [lila]x[/lila]');
  // Eine Leerzeile wird ein leerer Absatz (Clubdesk zeigt Absätze ohne Abstand). Mehrere Leerzeilen zählen einmal.
  assert.equal(alsHtml('A\n\n\nB\n\n').replace(/ style="[^"]*"/g, ''), '<p>A</p>\n<p>&nbsp;</p>\n<p>B</p>');
  assert.equal(alsText('A\n\n\nB\n\n'), 'A\n\nB');
  // Ein Wert mit Zeilenumbruch bleibt in seiner Tabellenzelle.
  assert.equal(fuelleClubdeskVorlage('| S | {schichten} |', { schichten: 'Früh\nSpät' }), '| S | Früh \\\\ Spät |');
});

test('T38c Admin bearbeitet die Vorlage in den Einstellungen, die Bausteine stehen daneben, Aufgebot kopiert den Text', async () => {
  const t = await neueDatenbank();
  const app = await starteApp(t.db);
  try {
    const s = await einsatz(t.db, 'Herbstmesse', inTagen(3, 9), inTagen(3, 17), 'Petersplatz');
    const admin = await anmelden(t.db, 'admin');
    const aufgebot = await anmelden(t.db, 'aufgebot');
    const sende = (cookie: string, felder: Record<string, string>) => fetch(`${app.url}/admin/vorlage`, {
      method: 'POST', redirect: 'manual',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(felder),
    });
    assert.equal((await sende(aufgebot.cookie, { _csrf: aufgebot.csrf, schluessel: CLUBDESK_TERMIN, betreff: 'x', text: 'y', version: '0' })).status, 403);

    const einst = await (await fetch(`${app.url}/admin/einstellungen/vorlagen`, { headers: { cookie: admin.cookie } })).text();
    assert.match(einst, /Text für den Clubdesk-Termin/);
    assert.match(einst, /class="karte bausteine"/);
    assert.match(einst, /\{abtreten\}/);
    assert.match(einst, /mit der Schicht «Herbstmesse/);

    // Unbekannte Vorlage: Fehler. Speichern: neue Version, eigenes Protokoll, «Änderung melden» bleibt Standard.
    await sende(admin.cookie, { _csrf: admin.csrf, schluessel: 'gibt_es_nicht', betreff: 'x', text: 'y' });
    assert.equal((await zeilen(t.db, 'SELECT * FROM vorlage')).length, 0);
    const ok = await sende(admin.cookie, { _csrf: admin.csrf, schluessel: CLUBDESK_TERMIN, version: '0', betreff: '{titel}', text: 'Treffpunkt: {ort}\r\n<b>{tenue}</b>' });
    assert.equal(ok.status, 303);
    assert.match(ok.headers.get('location') ?? '', /#clubdesk$/);
    assert.equal((await ladeVorlage(t.db, CLUBDESK_TERMIN)).version, 1);
    assert.equal((await ladeVorlage(t.db)).version, 0);
    const prot = await zeilen(t.db, "SELECT * FROM konfiguration_protokoll WHERE schluessel = 'Vorlage clubdesk_termin'");
    assert.equal(prot.length, 1);

    // Konflikt: Eingabe bleibt im richtigen Formular stehen.
    const konflikt = await sende(admin.cookie, { _csrf: admin.csrf, schluessel: CLUBDESK_TERMIN, version: '0', betreff: '{titel}', text: 'Mein neuer Text' });
    assert.equal(konflikt.status, 409);
    assert.match(await konflikt.text(), /<textarea id="clubdesk_text"[^>]*>Mein neuer Text<\/textarea>/);

    // Die Aufgebotsstelle sieht den fertigen Text zum Kopieren. HTML ist maskiert.
    await schreibe(t.db, 'UPDATE schicht SET tenue = ? WHERE id = ?', ['<i>Ausgang</i>', s.schichtId]);
    const seite = await (await fetch(`${app.url}/schichten/${s.schichtId}/termintext`, { headers: { cookie: aufgebot.cookie } })).text();
    assert.match(seite, /Treffpunkt: Petersplatz/);
    assert.match(seite, /&lt;b&gt;&lt;i&gt;Ausgang&lt;\/i&gt;&lt;\/b&gt;/);
    assert.match(seite, /data-kopieren-html="#cd_html"/);
    assert.match(seite, /<div class="karte cd-vorschau" id="cd_vorschau"><p>Treffpunkt: Petersplatz<br>/);

    // Standard wiederherstellen.
    assert.equal((await sende(admin.cookie, { _csrf: admin.csrf, schluessel: CLUBDESK_TERMIN, standard: '1' })).status, 303);
    assert.equal((await ladeVorlage(t.db, CLUBDESK_TERMIN)).text, STANDARD_CLUBDESK.text);
  } finally {
    await app.stopp();
    await t.ende();
  }
});
