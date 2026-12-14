/**
 * FREENOW-Empfang: nimmt die CSV aus GitHub entgegen und schreibt sie in den Tab "FreeNow"
 * der Tabelle "Umsatzdaten App".
 *
 * EINRICHTUNG (einmalig) in einem EIGENEN Apps-Script-Projekt "FreeNow Empfang"
 * (nicht im Projekt "automatik": dort gibt es schon ein doPost von TaxiFusion):
 *  1. Diese Datei als einzige Datei einfügen (Code.gs ersetzen).
 *  2. Funktion  freenowEinrichten  ausführen (Berechtigungen bestätigen).
 *     Im Protokoll steht ein Schlüssel -> in GitHub als Secret SHEETS_TOKEN eintragen (nicht in den Chat).
 *  3. Oben rechts "Bereitstellen" -> "Neue Bereitstellung" -> Typ "Web-App"
 *       Ausführen als: Ich
 *       Zugriff: Jeder
 *     -> Die angezeigte Web-App-URL (endet auf /exec) in GitHub als Secret SHEETS_WEBHOOK_URL eintragen.
 *  4. Funktion  freenowDiagnose  ausführen: prüft Tabelle, Lesen und Schreiben.
 *
 * Die CSV enthält die Einnahmen "Monat bis heute". Bei jedem Abruf werden die Zeilen
 * dieses Monats ersetzt, ältere Monate bleiben erhalten.
 */
var FN_APP_TABELLE = "1gDQmm1UU9dUC5ZYLufkk-mmZ_DvSXdkrfZAHh1M6hS0"; // "Umsatzdaten App"

/** Einmal ausführen: Ziel-Tabelle setzen und Schlüssel erzeugen (ein vorhandener Schlüssel bleibt). */
function freenowEinrichten() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty("APP_TABELLE_ID")) p.setProperty("APP_TABELLE_ID", FN_APP_TABELLE);
  const ss = SpreadsheetApp.openById(p.getProperty("APP_TABELLE_ID"));
  Logger.log("Ziel-Tabelle: " + ss.getName());
  let t = p.getProperty("FREENOW_TOKEN");
  if (!t) { t = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, ""); p.setProperty("FREENOW_TOKEN", t); }
  Logger.log("Schlüssel (nur in GitHub als SHEETS_TOKEN eintragen):\n" + t);
}

const FN_TAB = "FreeNow";

function freenowTokenErzeugen() {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, "");
  PropertiesService.getScriptProperties().setProperty("FREENOW_TOKEN", token);
  Logger.log("In GitHub als Secret SHEETS_TOKEN eintragen:\n" + token);
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const soll = PropertiesService.getScriptProperties().getProperty("FREENOW_TOKEN");
    if (!soll || body.token !== soll) return antwort({ ok: false, fehler: "Token ungültig" });
    if (body.quelle !== "freenow" || !body.csv) return antwort({ ok: false, fehler: "Keine CSV" });
    const n = freenowSchreiben(body.csv, body.datei || "", body.monat, body.von, body.bis, body.firma);
    return antwort({ ok: true, zeilen: n, tab: FN_TAB });
  } catch (err) {
    // Schritt mitliefern, damit im GitHub-Protokoll sichtbar ist, WO es hakt
    return antwort({ ok: false, fehler: String(err && err.message || err).slice(0, 300) + (err && err.schritt ? " [Schritt: " + err.schritt + "]" : "") });
  }
}

function antwort(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function freenowSchreiben(csvText, datei, monatParam, von, bis, firma) {
  const text = String(csvText).replace(/^﻿/, "");
  const ersteZeile = text.split(/\r?\n/)[0] || "";
  const zaehle = ch => ersteZeile.split(ch).length - 1;
  const trenner = [";", ",", "\t"].sort((x, y) => zaehle(y) - zaehle(x))[0];
  const zeilen = csvLesen(text, trenner).filter(r => r.some(c => String(c).trim() !== ""));
  if (zeilen.length < 1) return 0;
  const kopf = zeilen[0].map(String);
  const daten = zeilen.slice(1);

  const jetzt = new Date();
  const monat = /^\d{4}-\d{2}$/.test(String(monatParam || "")) ? String(monatParam) : Utilities.formatDate(jetzt, "Europe/Berlin", "yyyy-MM");
  const ss = fnZielTabelle();
  const sh = ss.getSheetByName(FN_TAB) || ss.insertSheet(FN_TAB);
  const header = ["Monat", "Von", "Bis", "Firma", "Abgerufen am", "Datei"].concat(kopf);

  // Vorhandene Zeilen anderer Monate behalten (nach Spaltennamen zugeordnet)
  let alt = [];
  if (sh.getLastRow() > 1) {
    const v = sh.getDataRange().getValues();
    const altKopf = v[0].map(String);
    const mk = x => x instanceof Date ? Utilities.formatDate(x, "Europe/Berlin", "yyyy-MM") : String(x);
    alt = v.slice(1).filter(r => mk(r[0]) !== monat).map(r => header.map(h => { const i = altKopf.indexOf(h); return i >= 0 ? r[i] : ""; }));
  }
  const neu = daten.map(r => [monat, von || "", bis || "", firma || "", Utilities.formatDate(jetzt, "Europe/Berlin", "dd.MM.yyyy HH:mm"), datei].concat(kopf.map((_, i) => r[i] !== undefined ? r[i] : "")));
  const alle = [header].concat(alt, neu);
  sh.clearContents();
  // Alles als Text speichern, sonst macht Google aus Beträgen wie "12.5" ein Datum
  sh.getRange(1, 1, alle.length, header.length).setNumberFormat("@");
  for (let i = 1; i < alle.length; i++) alle[i] = alle[i].map(v => v instanceof Date ? Utilities.formatDate(v, "Europe/Berlin", "dd.MM.yyyy HH:mm") : String(v));
  alle.forEach(r => { r[0] = r[0] instanceof Date ? Utilities.formatDate(r[0], "Europe/Berlin", "yyyy-MM") : String(r[0]); });
  sh.getRange(1, 1, alle.length, header.length).setValues(alle);
  sh.getRange(1, 1, 1, header.length).setFontWeight("bold");
  sh.setFrozenRows(1);
  return neu.length;
}

/** Robuster CSV-Leser: Anführungszeichen, Zeilenumbrüche in Feldern, Trenner ; , oder Tab. */
function csvLesen(text, t) {
  const rows = []; let row = []; let f = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"' && f.trim() === "") { q = true; f = ""; }
    else if (c === t) { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(f); rows.push(row); row = []; f = "";
    } else f += c;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  return rows.map(r => r.map(v => v.trim()));
}

/**
 * Ziel-Tabelle für alle App-Daten: eine eigene, schlanke Tabelle "Umsatzdaten App".
 * Wird beim ersten Lauf automatisch angelegt (in deinem Google Drive). So bleibt die
 * große Tabelle "automatik" unberührt und es gibt keine Zeitüberschreitungen.
 */
function fnZielTabelle() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty("APP_TABELLE_ID");
  if (id) {
    // Gespeicherte Tabelle öffnen. Schlägt das fehl, NICHT stillschweigend eine neue anlegen
    // (sonst würden Daten auf zwei Tabellen verteilt) – sondern den echten Grund melden.
    try { return SpreadsheetApp.openById(id); }
    catch (e) { const f = new Error("Tabelle 'Umsatzdaten App' nicht zugreifbar: " + (e && e.message || e)); f.schritt = "openById"; throw f; }
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const id2 = p.getProperty("APP_TABELLE_ID");
    if (id2) return SpreadsheetApp.openById(id2);
    let ss;
    try { ss = SpreadsheetApp.create("Umsatzdaten App"); }
    catch (e) { const f = new Error("Neue Tabelle konnte nicht angelegt werden: " + (e && e.message || e)); f.schritt = "create"; throw f; }
    p.setProperty("APP_TABELLE_ID", ss.getId());
    Logger.log("Neue Tabelle 'Umsatzdaten App' angelegt: " + ss.getUrl());
    return ss;
  } finally { lock.releaseLock(); }
}

/**
 * DIAGNOSE (manuell ausführen, wenn der FREENOW-Abruf "permission" meldet):
 * Prüft Schritt für Schritt Zugriff auf die Tabelle und schreibt eine Testzelle.
 * Ergebnis steht im Ausführungsprotokoll. Es werden keine Umsatzdaten verändert.
 */
function freenowDiagnose() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty("APP_TABELLE_ID");
  Logger.log("Token vorhanden: " + !!p.getProperty("FREENOW_TOKEN"));
  Logger.log("APP_TABELLE_ID gespeichert: " + (id ? id.slice(0, 6) + "…" : "NEIN"));
  try { Logger.log("Aktiver Benutzer: " + (Session.getEffectiveUser().getEmail() || "(nicht lesbar)")); } catch (e) { Logger.log("Benutzer: " + e.message); }
  if (id) {
    try {
      const ss = SpreadsheetApp.openById(id);
      Logger.log("openById OK: " + ss.getName() + " | Tabs: " + ss.getSheets().map(s => s.getName()).join(", "));
      try { Logger.log("Rechte: Eigentümer=" + (ss.getOwner() ? ss.getOwner().getEmail() : "?")); } catch (e) {}
      const t = ss.getSheetByName("_diagnose") || ss.insertSheet("_diagnose");
      t.getRange(1, 1).setValue("OK " + new Date().toISOString());
      Logger.log("Schreiben OK (Tab _diagnose).");
      ss.deleteSheet(t);
      Logger.log("=> Tabelle ist lesbar und beschreibbar. Fehler kommt dann von der Web-App-Bereitstellung (neu bereitstellen).");
    } catch (e) { Logger.log("FEHLER bei Tabelle: " + (e && e.message || e) + "\n=> Tabelle gelöscht/verschoben/Freigabe entzogen? Dann freenowTabelleNeu() ausführen oder APP_TABELLE_ID in Script-Eigenschaften korrigieren."); }
  } else {
    try { const ss = SpreadsheetApp.create("Umsatzdaten App Test"); Logger.log("Anlegen OK: " + ss.getUrl()); DriveApp.getFileById(ss.getId()).setTrashed(true); }
    catch (e) { Logger.log("FEHLER beim Anlegen: " + (e && e.message || e) + "\n=> Berechtigungen für das Projekt neu erteilen (eine Funktion manuell ausführen und 'Zugriff prüfen' bestätigen)."); }
  }
}

/** Nur nach Rücksprache: verwirft die gespeicherte Tabellen-ID, beim nächsten Abruf wird eine NEUE leere Tabelle angelegt. */
function freenowTabelleNeu() {
  PropertiesService.getScriptProperties().deleteProperty("APP_TABELLE_ID");
  Logger.log("APP_TABELLE_ID gelöscht. Nächster Abruf legt 'Umsatzdaten App' neu an (alte Daten bleiben in der alten Tabelle).");
}
