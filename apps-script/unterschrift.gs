/**
 * Unterschrift per Link / QR-Code: der Fahrer unterschreibt auf dem eigenen Handy, die Unterschrift kommt in die App zurück.
 *
 * Ablauf:
 *  1. In der App (Quittung → „Unterschrift per Link/QR“) legt die App in deinem Google Drive eine kleine Datei
 *     „Flottencockpit Unterschrift-Auftrag <Kennung>“ ab (Text der Quittung + Ablaufzeit, KEINE Kontodaten) und zeigt einen QR-Code
 *     mit dem Link  <Web-App-URL>?t=<Kennung>.
 *  2. Der Fahrer öffnet den Link, sieht die Quittung, unterschreibt mit dem Finger und tippt „Unterschrift senden“.
 *  3. Dieses Skript legt die Unterschrift als „Flottencockpit Unterschrift-Ergebnis <Kennung>“ in dein Drive und löscht den Auftrag.
 *     Der Link gilt nur einmal und nur bis zur Ablaufzeit (Standard 30 Minuten, in der Auftragsdatei).
 *  4. Die App holt die Ergebnis-Datei ab, setzt die Unterschrift in die Quittung und löscht die Datei.
 *
 * Der Link verrät nichts: er enthält nur die zufällige Kennung. Alle Angaben stehen in deinem Drive.
 *
 * EINRICHTUNG (einmalig, 3 Minuten) – eigenes Apps-Script-Projekt (script.google.com → „Neues Projekt“, Name „Unterschrift“):
 *  1. Diese Datei als einzige Datei einfügen (Inhalt von Code.gs ersetzen), speichern.
 *  2. Oben rechts „Bereitstellen“ → „Neue Bereitstellung“ → Zahnrad „Typ auswählen“ → „Web-App“
 *       Beschreibung: Unterschrift
 *       Ausführen als: Ich
 *       Wer hat Zugriff: Jeder
 *     → „Bereitstellen“, Berechtigungen bestätigen (Drive). Die angezeigte Web-App-URL (endet auf /exec) kopieren.
 *  3. In der App beim ersten Mal unter „Unterschrift per Link/QR“ die URL einfügen. Fertig.
 *
 * Nach einer Änderung an dieser Datei: „Bereitstellen“ → „Bereitstellungen verwalten“ → Stift → Version „Neue Version“.
 */

var US_AUFTRAG = "Flottencockpit Unterschrift-Auftrag ";
var US_ERGEBNIS = "Flottencockpit Unterschrift-Ergebnis ";

function usKennungOk(t) { return typeof t === "string" && /^[A-Za-z0-9]{16,48}$/.test(t); }

function usAuftragSuchen(t) {
  var it = DriveApp.getFilesByName(US_AUFTRAG + t);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}

function usSeite(inhalt) {
  return HtmlService.createHtmlOutput(inhalt).setTitle("Unterschrift")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function usEsc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
}

function usMeldung(titel, text) {
  return usSeite('<body style="font-family:system-ui,sans-serif;margin:24px;max-width:480px"><h2>' + usEsc(titel) + '</h2><p>' + usEsc(text) + '</p></body>');
}

function doGet(e) {
  var t = e && e.parameter && e.parameter.t;
  if (!usKennungOk(t)) return usMeldung("Link ungültig", "Bitte einen neuen QR-Code anfordern.");
  var f = usAuftragSuchen(t);
  if (!f) return usMeldung("Link nicht mehr gültig", "Die Unterschrift wurde schon abgegeben oder der Link ist abgelaufen. Bitte einen neuen QR-Code anfordern.");
  var a; try { a = JSON.parse(f.getBlob().getDataAsString()); } catch (err) { return usMeldung("Link ungültig", "Bitte einen neuen QR-Code anfordern."); }
  if (!a || !a.bis || Date.now() > a.bis) { try { f.setTrashed(true); } catch (x) {} return usMeldung("Link abgelaufen", "Bitte einen neuen QR-Code anfordern."); }
  var zeilen = (a.zeilen || []).slice(0, 12).map(function (z) {
    return '<tr><td class="l">' + usEsc(z[0]) + '</td><td class="v">' + usEsc(z[1]) + '</td></tr>';
  }).join("");
  var html =
    '<!doctype html><html><head><meta charset="utf-8"><base target="_top"><style>' +
    'body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:18px;color:#16213a;background:#fff;max-width:520px;margin:0 auto}' +
    'h2{margin:0 0 4px;font-size:20px}p{margin:6px 0;color:#445}table{width:100%;border-collapse:collapse;margin:12px 0}' +
    'td{padding:6px 4px;border-bottom:1px solid #e3e6ee;font-size:15px;vertical-align:top}td.l{color:#667}td.v{text-align:right;font-weight:600}' +
    '.pad{border:2px dashed #9aa4bd;border-radius:10px;position:relative;margin-top:14px;background:#fafbff}' +
    'canvas{display:block;width:100%;height:180px;touch-action:none}.hint{position:absolute;left:0;right:0;bottom:6px;text-align:center;color:#9aa4bd;font-size:12px;pointer-events:none}' +
    '.b{display:block;width:100%;padding:14px;margin-top:12px;border-radius:10px;border:1px solid #c9cfdf;background:#fff;font-size:16px}' +
    '.p{background:#16246b;color:#fff;border-color:#16246b}.p[disabled]{opacity:.45}#m{margin-top:12px;font-weight:600}' +
    '</style></head><body>' +
    '<h2>' + usEsc(a.titel || "Unterschrift") + '</h2><p>' + usEsc(a.firma || "") + '</p>' +
    '<table>' + zeilen + '</table><p>' + usEsc(a.text || "Mit meiner Unterschrift bestätige ich die oben genannten Angaben.") + '</p>' +
    '<div class="pad"><canvas id="c"></canvas><div class="hint">Hier mit dem Finger unterschreiben</div></div>' +
    '<button class="b" id="x">Löschen</button><button class="b p" id="s" disabled>Unterschrift senden</button><div id="m"></div>' +
    '<script>' +
    'var c=document.getElementById("c"),s=document.getElementById("s"),m=document.getElementById("m"),d=false,has=false,ctx;' +
    'function init(){var r=c.getBoundingClientRect(),k=window.devicePixelRatio||1;c.width=Math.round(r.width*k);c.height=Math.round(r.height*k);ctx=c.getContext("2d");ctx.scale(k,k);ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#16246b";ctx.lineWidth=2.6}' +
    'function p(e){var r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]}' +
    'c.addEventListener("pointerdown",function(e){e.preventDefault();c.setPointerCapture(e.pointerId);d=true;var q=p(e);ctx.beginPath();ctx.moveTo(q[0],q[1]);ctx.lineTo(q[0]+.1,q[1]+.1);ctx.stroke()});' +
    'c.addEventListener("pointermove",function(e){if(!d)return;e.preventDefault();var q=p(e);ctx.lineTo(q[0],q[1]);ctx.stroke();if(!has){has=true;s.disabled=false}});' +
    'function up(){d=false}c.addEventListener("pointerup",up);c.addEventListener("pointercancel",up);' +
    'document.getElementById("x").onclick=function(){ctx.clearRect(0,0,c.width,c.height);has=false;s.disabled=true};' +
    's.onclick=function(){s.disabled=true;m.textContent="Wird gesendet …";' +
    'var o=document.createElement("canvas"),w=Math.min(700,c.width);o.width=w;o.height=Math.round(c.height*w/c.width);o.getContext("2d").drawImage(c,0,0,o.width,o.height);' +
    'google.script.run.withSuccessHandler(function(r){if(r&&r.ok){document.body.innerHTML="<h2>Danke!</h2><p>Die Unterschrift wurde übermittelt. Du kannst diese Seite schließen.</p>"}else{m.textContent=(r&&r.fehler)||"Fehler – bitte neu versuchen.";s.disabled=false}})' +
    '.withFailureHandler(function(){m.textContent="Senden nicht möglich – bitte neu versuchen.";s.disabled=false}).usUnterschriftSpeichern(' + JSON.stringify(t) + ',o.toDataURL("image/png"))};' +
    'init();' +
    '<\/script></body></html>';
  return usSeite(html);
}

/** Wird von der Seite aufgerufen. Prüft Kennung, Ablauf und Einmaligkeit, legt das Ergebnis im Drive ab. */
function usUnterschriftSpeichern(t, dataUrl) {
  try {
    if (!usKennungOk(t)) return { ok: false, fehler: "Link ungültig." };
    if (typeof dataUrl !== "string" || dataUrl.indexOf("data:image/png;base64,") !== 0 || dataUrl.length > 400000) return { ok: false, fehler: "Unterschrift ungültig." };
    var lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      var f = usAuftragSuchen(t);
      if (!f) return { ok: false, fehler: "Der Link ist nicht mehr gültig (schon unterschrieben oder abgelaufen)." };
      var a = JSON.parse(f.getBlob().getDataAsString());
      if (!a || !a.bis || Date.now() > a.bis) { f.setTrashed(true); return { ok: false, fehler: "Der Link ist abgelaufen." }; }
      DriveApp.createFile(US_ERGEBNIS + t, JSON.stringify({ kennung: t, data: dataUrl, am: new Date().toISOString() }), "text/plain");
      f.setTrashed(true); // Auftrag ist verbraucht → Link gilt nur einmal
      return { ok: true };
    } finally { lock.releaseLock(); }
  } catch (err) {
    return { ok: false, fehler: String(err && err.message || err).slice(0, 200) };
  }
}

/** Aufräumen: Aufträge und Ergebnisse, die älter als 1 Tag sind, löschen. Optional per Zeitplan (täglich) einrichten. */
function usAufraeumen() {
  var grenze = Date.now() - 24 * 3600 * 1000, n = 0;
  [US_AUFTRAG, US_ERGEBNIS].forEach(function (p) {
    var it = DriveApp.searchFiles('title contains "' + p.trim() + '" and trashed = false');
    while (it.hasNext()) { var f = it.next(); if (f.getDateCreated().getTime() < grenze) { f.setTrashed(true); n++; } }
  });
  Logger.log(n + " alte Dateien gelöscht.");
}
