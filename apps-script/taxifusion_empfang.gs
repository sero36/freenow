/**
 * TaxiFusion-Empfang: nimmt die Schichten entgegen, die die Chrome-Erweiterung „TaxiFusion → Flottencockpit“
 * aus deiner angemeldeten TaxiFusion-Sitzung holt, und schreibt sie in „Umsatzdaten App“ (Tab "TF Schichten" + "TF Status").
 * Hintergrund: Seit 04.12.2026 beantwortet TaxiFusion Anfragen von Google-Servern nicht mehr (404) – der Abruf läuft
 * deshalb im eigenen Browser, Google bekommt nur noch das Ergebnis.
 *
 * EINRICHTUNG (einmalig) – in einem EIGENEN Apps-Script-Projekt (script.google.com → „Neues Projekt“, Name „TaxiFusion Empfang“),
 * NICHT im Projekt der Tabelle „automatik“ (dort gibt es schon ein doPost für FreeNow – zwei doPost würden sich überschreiben):
 *  1. Zwei Dateien anlegen: „taxifusion_import“ (Inhalt von taxifusion_import.gs) und „taxifusion_empfang“ (diese Datei).
 *  2. Funktion tfEmpfangEinrichten ausführen (Berechtigungen bestätigen). Im Protokoll steht der Schlüssel.
 *     → In der Chrome-Erweiterung unter „Einstellungen“ als Schlüssel eintragen. Nicht in den Chat, nicht ins Repository.
 *  3. „Bereitstellen“ → „Neue Bereitstellung“ → Typ „Web-App“, Ausführen als: Ich, Zugriff: Jeder → „Bereitstellen“.
 *     → Die Web-App-URL (endet auf /exec) in der Erweiterung als Web-App-Adresse eintragen.
 *  In diesem Projekt KEIN tfEinrichten ausführen (kein Zeitplan nötig – die Erweiterung liefert die Daten).
 */

var TF_EMPFANG_TABELLE = "1gDQmm1UU9dUC5ZYLufkk-mmZ_DvSXdkrfZAHh1M6hS0"; // „Umsatzdaten App“

/** Einmal ausführen: Ziel-Tabelle setzen und Schlüssel erzeugen (bestehender Schlüssel bleibt). */
function tfEmpfangEinrichten() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty("APP_TABELLE_ID")) p.setProperty("APP_TABELLE_ID", TF_EMPFANG_TABELLE);
  let k = p.getProperty("TF_UPLOAD_KEY");
  if (!k) { k = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, ""); p.setProperty("TF_UPLOAD_KEY", k); }
  const ss = SpreadsheetApp.openById(p.getProperty("APP_TABELLE_ID"));
  Logger.log("Ziel-Tabelle: " + ss.getName());
  Logger.log("Schlüssel für die Chrome-Erweiterung (nur dort eintragen):\n" + k);
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const soll = PropertiesService.getScriptProperties().getProperty("TF_UPLOAD_KEY");
    if (!soll || body.token !== soll) return tfAntwort({ ok: false, fehler: "Schlüssel ungültig" });
    if (body.quelle !== "taxifusion" || !Array.isArray(body.konten)) return tfAntwort({ ok: false, fehler: "Keine TaxiFusion-Daten" });
    return tfAntwort(tfEmpfangSchreiben(body.konten, new Date()));
  } catch (err) {
    return tfAntwort({ ok: false, fehler: String(err && err.message || err).slice(0, 200) });
  }
}

function doGet() { return tfAntwort({ ok: true, info: "TaxiFusion-Empfang bereit" }); }

/** Schreibt die Schichten aller gelieferten Konten; nur bekannte Konten (TF_KONTEN) werden übernommen. */
function tfEmpfangSchreiben(konten, jetzt) {
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const ss = tfZielTabelle();
    const sheet = ss.getSheetByName(TF_BLATT) || ss.insertSheet(TF_BLATT);
    const status = []; let zeilen = []; const ergebnis = [];
    const rohAn = !!PropertiesService.getScriptProperties().getProperty("TF_ROH_SHEET");
    for (const k of konten) {
      const konto = TF_KONTEN.filter(x => x.kunde === String(k.kunde))[0];
      if (!konto) { ergebnis.push(k.kunde + ": unbekanntes Konto – übersprungen"); continue; }
      if (k.fehler) { status.push([konto.firma, konto.kunde, "FEHLER", String(k.fehler).slice(0, 200), jetzt]); ergebnis.push(konto.kunde + ": Fehler"); continue; }
      const shifts = Array.isArray(k.shifts) ? k.shifts : [];
      zeilen = zeilen.concat(shifts.map(s => tfZeile(s, konto, jetzt)));
      if (rohAn) { try { tfRohSpeichern(shifts, konto, jetzt); } catch (e) { } }
      status.push([konto.firma, konto.kunde, "OK", shifts.length + " Schichten (über Chrome-Erweiterung)", jetzt]);
      ergebnis.push(konto.kunde + ": " + shifts.length);
    }
    tfWiederholung(() => tfZusammenfuehren(sheet, zeilen));
    try { tfWiederholung(() => tfStatus(ss, status)); } catch (e) { }
    return { ok: true, geschrieben: zeilen.length, konten: ergebnis };
  } finally { lock.releaseLock(); }
}

function tfAntwort(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
