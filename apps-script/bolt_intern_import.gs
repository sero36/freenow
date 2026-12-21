/**
 * Bolt-Fahrten von HDP Drive Plus über deren eigenen Zugang („intern API“, nur lesend) – eigener Zugang neben dem Taxi-Bolt-Zugang.
 * Schreibt alle Fahrten in das Blatt „Bolt Intern“ der Tabelle „automatik“. Das Flottencockpit liest dieses Blatt
 * zusätzlich zu „Bolt API“ (doppelte Fahrten werden in der App erkannt und nur einmal gezählt).
 * Alle Namen haben das Präfix fbi/FBI bzw. flottenBoltIntern…, damit sie nicht mit anderen Skripten kollidieren.
 *
 * EINRICHTUNG (einmalig, im Apps-Script-Projekt der Tabelle „automatik“):
 *  1. Diese Datei als neue Skriptdatei einfügen.
 *  2. Projekteinstellungen → Script-Eigenschaften:
 *       HDP_INTERN_API_KEY = der vollständige API-Schlüssel (beginnt mit „hdp_“)
 *       (optional) HDP_INTERN_API_URL = Basis-Adresse, Standard https://hdpdriveplus-intern.de/api/partner/v1
 *       (optional) BOLT_SHEET_ID = ID der Zieltabelle, Standard: Tabelle „automatik“
 *     Den Schlüssel NUR hier eintragen – nicht in ein Tabellenblatt und nicht in den Code.
 *  3. Funktion flottenBoltInternEinrichten() einmal ausführen (Berechtigungen bestätigen).
 *     → lädt Vormonat + laufenden Monat und legt einen täglichen Abruf (ca. 6 Uhr) an.
 *  Fehlersuche: flottenBoltInternTest() zeigt im Ausführungsprotokoll, was die Schnittstelle antwortet (ohne den Schlüssel).
 *
 * Schnittstelle: GET /fahrten?von=TT.MM.JJJJ&bis=TT.MM.JJJJ (max. 62 Tage je Anfrage, max. 60 Anfragen/Minute),
 * Header X-API-Key. Felder je Fahrt: datum, start, ende, status, fahrer_uuid, fahrer, fahrzeug_uuid, kennzeichen,
 * kategorie, km, preis, trinkgeld, bar. Eine Provision liefert die Schnittstelle (Stand 12/2026) nicht – kommt ein Feld
 * „provision“/„kommission“/„commission“ dazu, wird es automatisch übernommen. Bis dahin schätzt die App sie mit dem Satz aus der Fahrerkasse.
 */

var FBI_STANDARD_URL = 'https://hdpdriveplus-intern.de/api/partner/v1';
var FBI_STANDARD_SHEET = '1QOxY10TAa05cjQzmvwUXHZ2XzoY54b208Zh7xX4uqpg'; // „automatik“
var FBI_TAB = 'Bolt Intern';
var FBI_FIRMA = 'HDP Drive Plus GmbH'; // Bolt-Zugang von HDP Drive Plus – Fahrten gehören zur Firma HDP Drive Plus
var FBI_KOPF = ['Auftrags-Nr', 'Datum', 'Fahrer', 'Fahrer-UUID', 'Status', 'Zahlungsart', 'Kategorie',
  'Abholung', 'Ende', 'km', 'Kennzeichen', 'Fahrzeug-UUID', 'Fahrpreis', 'Trinkgeld', 'Provision', 'Firma', 'Abgerufen am'];

/** Einmal ausführen: Nachladen (Vormonat + laufender Monat) und täglichen Abruf anlegen. */
function flottenBoltInternEinrichten() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'flottenBoltInternTaeglich') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('flottenBoltInternTaeglich').timeBased().everyDays(1).atHour(6).create();
  flottenBoltInternNachladen();
}

/** Täglich: die letzten 4 Tage neu laden (Bolt korrigiert Preise teils nachträglich). */
function flottenBoltInternTaeglich() {
  var bis = new Date(), von = new Date(bis.getTime() - 4 * 86400000);
  fbiLaden_(von, bis);
}

/** Vormonat + laufenden Monat komplett laden (z. B. nach der Einrichtung oder zum Reparieren). */
function flottenBoltInternNachladen() {
  var d = new Date();
  fbiLaden_(new Date(d.getFullYear(), d.getMonth() - 1, 1), d);
}

/** Fehlersuche: zeigt Antwort-Codes und die ersten Datensätze im Protokoll (der Schlüssel wird nie ausgegeben). */
function flottenBoltInternTest() {
  var key = fbiKey_();
  Logger.log('HDP_INTERN_API_KEY: ' + (key ? key.length + ' Zeichen, beginnt mit ' + key.slice(0, 4) : 'FEHLT'));
  ['fahrzeuge', 'fahrer'].forEach(function (pfad) {
    var r = UrlFetchApp.fetch(fbiUrl_() + '/' + pfad, {method: 'get', muteHttpExceptions: true, headers: {'X-API-Key': key}});
    Logger.log(pfad + ' → HTTP ' + r.getResponseCode() + ' · ' + r.getContentText().slice(0, 300));
  });
  var heute = fbiDatum_(new Date()), vor = fbiDatum_(new Date(Date.now() - 2 * 86400000));
  var r2 = UrlFetchApp.fetch(fbiUrl_() + '/fahrten?von=' + vor + '&bis=' + heute, {method: 'get', muteHttpExceptions: true, headers: {'X-API-Key': key}});
  Logger.log('fahrten ' + vor + '–' + heute + ' → HTTP ' + r2.getResponseCode() + ' · ' + r2.getContentText().slice(0, 500));
}

/** Fahrzeug- und Fahrerliste der Schnittstelle in die Blätter „Bolt Intern Fahrzeuge“ / „Bolt Intern Fahrer“ schreiben
 *  (nur lesend; zeigt, welche Kennzeichen HDP Drive Plus bei Bolt hinterlegt hat – auch Autos ohne Fahrten).
 *  Einmal ausführen; der Schlüssel bleibt in den Script-Eigenschaften und wird nie ausgegeben. */
function flottenBoltInternListen() {
  var sheetId = PropertiesService.getScriptProperties().getProperty('BOLT_SHEET_ID') || FBI_STANDARD_SHEET;
  var ss = SpreadsheetApp.openById(sheetId);
  [['fahrzeuge', 'Bolt Intern Fahrzeuge'], ['fahrer', 'Bolt Intern Fahrer']].forEach(function (x) {
    var liste = fbiListe_(fbiAufruf_(x[0]));
    var sh = ss.getSheetByName(x[1]) || ss.insertSheet(x[1]);
    sh.clearContents();
    if (!liste.length) { sh.getRange(1, 1).setValue('keine Einträge (' + fbiDatum_(new Date()) + ')'); return; }
    var spalten = [];
    liste.forEach(function (o) { Object.keys(o || {}).forEach(function (k) { if (spalten.indexOf(k) < 0) spalten.push(k); }); });
    var zeilen = liste.map(function (o) { return spalten.map(function (k) { var v = o[k]; return v !== null && typeof v === 'object' ? JSON.stringify(v) : (v === undefined ? '' : v); }); });
    sh.getRange(1, 1, 1, spalten.length).setValues([spalten]);
    sh.getRange(2, 1, zeilen.length, spalten.length).setValues(zeilen);
  });
}

function fbiKey_() { return String(PropertiesService.getScriptProperties().getProperty('HDP_INTERN_API_KEY') || '').trim(); }
function fbiUrl_() { return String(PropertiesService.getScriptProperties().getProperty('HDP_INTERN_API_URL') || FBI_STANDARD_URL).trim().replace(/\/+$/, ''); }
function fbiDatum_(d) { return Utilities.formatDate(d, 'Europe/Berlin', 'dd.MM.yyyy'); }

function fbiLaden_(von, bis) {
  var props = PropertiesService.getScriptProperties();
  var sheetId = props.getProperty('BOLT_SHEET_ID') || FBI_STANDARD_SHEET;
  var status = {zeit: new Date(), ergebnis: 'OK', details: ''};
  try {
    if (!fbiKey_()) throw new Error('Script-Eigenschaft HDP_INTERN_API_KEY fehlt.');
    var alle = [];
    // höchstens 62 Tage je Anfrage → in 60-Tage-Stücken laden
    for (var a = new Date(von.getFullYear(), von.getMonth(), von.getDate()); a <= bis; a = new Date(a.getTime() + 60 * 86400000)) {
      var b = new Date(Math.min(bis.getTime(), a.getTime() + 59 * 86400000));
      alle = alle.concat(fbiFahrten_(a, b));
    }
    var n = fbiSchreiben_(sheetId, alle);
    status.details = alle.length + ' Fahrten geladen, ' + n.neu + ' neu, ' + n.aktualisiert + ' aktualisiert' + (n.entfernt ? ', ' + n.entfernt + ' abgelehnte Aufträge entfernt' : '') + ' (' + fbiDatum_(von) + '–' + fbiDatum_(bis) + ')';
  } catch (e) {
    status.ergebnis = 'FEHLER';
    status.details = String(e && e.message || e).slice(0, 400);
    Logger.log(status.details);
  }
  fbiStatus_(sheetId, status);
  if (status.ergebnis !== 'OK') throw new Error('Bolt-Intern-Abruf: ' + status.details);
}

function fbiAufruf_(pfad) {
  for (var versuch = 0; versuch < 5; versuch++) {
    var r = UrlFetchApp.fetch(fbiUrl_() + '/' + pfad, {method: 'get', muteHttpExceptions: true, headers: {'X-API-Key': fbiKey_(), Accept: 'application/json'}});
    var http = r.getResponseCode();
    if (http === 429) { Utilities.sleep(5000 * (versuch + 1)); continue; }          // max. 60 Anfragen pro Minute
    if (http === 503 && versuch < 4) { Utilities.sleep(10000); continue; }          // Bolt kurz nicht erreichbar
    var j; try { j = JSON.parse(r.getContentText()); } catch (e) { throw new Error(pfad.split('?')[0] + ': keine gültige Antwort (HTTP ' + http + ')'); }
    if (http === 200 && j && j.success !== false) return j;
    if (http === 401) throw new Error('API-Schlüssel fehlt, ist falsch oder gesperrt (HTTP 401).');
    throw new Error(pfad.split('?')[0] + ': HTTP ' + http + (j && j.error ? ' – ' + j.error : ''));
  }
  throw new Error(pfad.split('?')[0] + ': zu viele Anfragen, bitte später erneut versuchen.');
}

/** Liste aus der Antwort holen – je nach Antwortform direkt ein Array oder unter fahrten/data/items. */
function fbiListe_(j) {
  if (Array.isArray(j)) return j;
  var L = j && (j.fahrten || j.data || j.items || j.liste);
  if (Array.isArray(L)) return L;
  if (L && Array.isArray(L.fahrten)) return L.fahrten;
  return [];
}

function fbiFahrten_(von, bis) {
  return fbiListe_(fbiAufruf_('fahrten?von=' + fbiDatum_(von) + '&bis=' + fbiDatum_(bis))).filter(fbiEcht_);
}
/** Nur echte Fahrten speichern: abgeschlossen oder mit Betrag. Abgelehnte/verpasste Aufträge (z. B. driver_rejected, Preis 0)
 *  würden die Tabelle sonst stark aufblähen (mehrere Tausend Zeilen im Monat) und spielen für Kasse und Umsatz keine Rolle. */
function fbiEcht_(f) {
  return /finish|complete|done|abgeschlossen/i.test(String(f && f.status || '')) || Number(fbiZahl_(f && f.preis)) > 0 || Number(fbiZahl_(f && f.trinkgeld)) > 0;
}

function fbiZahl_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return v;
  var s = String(v).replace(/[€\s]/g, '');
  if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  var n = Number(s); return isFinite(n) ? n : '';
}
/** TT.MM.JJJJ → JJJJ-MM-TT (für die Spalte „Datum“) */
function fbiIso_(d) { var m = String(d || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : String(d || ''); }
function fbiBar_(v) { return v === true || /^(true|1|ja|yes|bar|cash)$/i.test(String(v)); }

/** Eindeutiger Schlüssel je Fahrt (die Schnittstelle liefert keine Auftragsnummer): Fahrer, Fahrzeug, Datum, Start */
function fbiRef_(f) {
  var roh = [f.fahrer_uuid || f.fahrer || '', f.fahrzeug_uuid || f.kennzeichen || '', f.datum || '', f.start || ''].join('|');
  return 'INT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, roh)).slice(0, 16);
}

function fbiZeile_(f, jetzt) {
  var tag = String(f.datum || '');
  return [
    fbiRef_(f),
    fbiIso_(tag),
    f.fahrer || f.name || '',
    f.fahrer_uuid || '',
    f.status || '',
    fbiBar_(f.bar) ? 'cash' : 'app',
    f.kategorie || '',
    f.start ? (tag + ' ' + f.start).trim() : '',
    f.ende ? (tag + ' ' + f.ende).trim() : '',
    fbiZahl_(f.km),
    f.kennzeichen || '',
    f.fahrzeug_uuid || '',
    fbiZahl_(f.preis),
    fbiZahl_(f.trinkgeld),
    fbiZahl_(f.provision != null ? f.provision : (f.kommission != null ? f.kommission : f.commission)), // Provision – sobald die Schnittstelle sie liefert
    FBI_FIRMA,
    jetzt
  ];
}

/** Schreibt/aktualisiert Fahrten anhand des Schlüssels (keine Doppelten). */
function fbiSchreiben_(sheetId, fahrten) {
  var ss = SpreadsheetApp.openById(sheetId);
  var sh = ss.getSheetByName(FBI_TAB) || ss.insertSheet(FBI_TAB);
  if (sh.getLastRow() === 0) { sh.appendRow(FBI_KOPF); sh.setFrozenRows(1); }
  var kopf = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
  if (kopf.join('|') !== FBI_KOPF.join('|')) sh.getRange(1, 1, 1, FBI_KOPF.length).setValues([FBI_KOPF]);
  // Alles in einem Rutsch: vorhandene Zeilen lesen, neue/aktualisierte einsortieren, unechte Aufträge entfernen, zurückschreiben
  var n = sh.getLastRow() - 1, zeilen = [], index = {};
  if (n > 0) sh.getRange(2, 1, n, FBI_KOPF.length).getValues().forEach(function (r) { if (r[0] && index[String(r[0])] === undefined) { index[String(r[0])] = zeilen.length; zeilen.push(r); } });
  var jetzt = Utilities.formatDate(new Date(), 'Europe/Berlin', 'dd.MM.yyyy HH:mm');
  var neu = 0, aktualisiert = 0, gesehen = {};
  fahrten.forEach(function (f) {
    var z = fbiZeile_(f, jetzt), ref = z[0];
    if (gesehen[ref]) return; gesehen[ref] = true;
    if (index[ref] !== undefined) { zeilen[index[ref]] = z; aktualisiert++; } else { index[ref] = zeilen.length; zeilen.push(z); neu++; }
  });
  // Abgelehnte/verpasste Aufträge ohne Betrag (auch aus früheren Läufen) entfernen
  var vorher = zeilen.length;
  zeilen = zeilen.filter(function (r) { return /finish|complete|done|abgeschlossen/i.test(String(r[4] || '')) || Number(r[12]) > 0 || Number(r[13]) > 0; });
  var entfernt = vorher - zeilen.length;
  if (n > 0) sh.getRange(2, 1, n, Math.max(FBI_KOPF.length, sh.getLastColumn())).clearContent();
  if (zeilen.length) sh.getRange(2, 1, zeilen.length, FBI_KOPF.length).setValues(zeilen);
  // Beträge als Zahl formatieren – verhindert, dass Sheets sie in Datumsangaben verwandelt
  if (zeilen.length) sh.getRange(2, 13, zeilen.length, 3).setNumberFormat('0.00');
  return {neu: neu, aktualisiert: aktualisiert, entfernt: entfernt};
}

function fbiStatus_(sheetId, s) {
  try {
    var ss = SpreadsheetApp.openById(sheetId);
    var sh = ss.getSheetByName('Bolt Intern Status') || ss.insertSheet('Bolt Intern Status');
    sh.clear();
    sh.getRange(1, 1, 2, 3).setValues([['Zeitpunkt', 'Ergebnis', 'Details'], [s.zeit, s.ergebnis, s.details]]);
  } catch (e) { Logger.log('Status konnte nicht geschrieben werden: ' + e); }
}
