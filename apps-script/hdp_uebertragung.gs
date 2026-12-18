/**
 * HDP-Übertragung: legt neue Fahrer automatisch im HDP-Portal an („Mitarbeiter anlegen“ auf hdpdriveplus-intern.de).
 * Den Arbeitsvertrag erzeugt danach das HDP-Portal selbst aus diesen Angaben. Es werden KEINE Dokumente/PDFs übertragen,
 * nur die Angaben aus dem Formular.
 *
 * Ablauf:
 *  1. In der App beim Fahrer (Firma HDP Drive Plus) → „An HDP übertragen“. Die App legt in deinem Google Drive
 *     eine kleine Datei „Flottencockpit HDP-Auftrag“ mit den Formularangaben ab.
 *  2. Dieses Skript schaut alle 5 Minuten nach solchen Dateien, meldet sich mit deinen Zugangsdaten bei HDP an
 *     und füllt „Mitarbeiter anlegen“ aus (wie „Anlegen“ drücken).
 *  3. Danach wird die Datei mit dem Ergebnis überschrieben (die Fahrerangaben werden dabei entfernt) und heißt
 *     „Flottencockpit HDP-Ergebnis“. Die App liest das Ergebnis, zeigt „✓ bei HDP angelegt“ und löscht die Datei.
 *
 * EINRICHTUNG (einmalig) – eigenes Apps-Script-Projekt (script.google.com → „Neues Projekt“, Name „HDP Übertragung“):
 *  1. Diese Datei als einzige Datei einfügen (Inhalt von Code.gs ersetzen).
 *  2. Zahnrad „Projekteinstellungen“ → „Script-Eigenschaften“ → hinzufügen:
 *       HDP_WEB_USER = dein Benutzername für hdpdriveplus-intern.de
 *       HDP_WEB_PW   = dein Passwort
 *     (Nur dort eintragen – nicht in den Chat, nicht in die App, nicht ins Repository.)
 *  3. Funktion hdpLoginTest ausführen (Berechtigungen bestätigen). Sie meldet sich nur an und prüft das Formular –
 *     es wird NICHTS angelegt. Im Protokoll muss „✓ Login ok“ und „✓ Formular ok“ stehen.
 *  4. Funktion hdpEinrichten ausführen → legt den 5-Minuten-Zeitplan an. Fertig.
 */

var HDP_BASIS = "https://hdpdriveplus-intern.de";
var HDP_NEU_PFAD = "/zentrale/mitarbeiter/neu";
var HDP_AUFTRAG = "Flottencockpit HDP-Auftrag";
var HDP_ERGEBNIS = "Flottencockpit HDP-Ergebnis";
// Felder, die das Skript ins HDP-Formular schreibt (alles andere aus dem Auftrag wird ignoriert)
var HDP_FELDER = ["anrede", "vorname", "nachname", "geburtsdatum", "geburtsort", "nationalitaet", "familienstand", "anzahl_kinder",
  "strasse", "hausnummer", "plz", "stadt", "land", "mobil", "email", "bereich", "bereich_custom", "status", "angemeldet",
  "vertragsart", "befristet", "befristet_bis", "eintrittsdatum", "probezeit_monate", "wochenstunden", "urlaubstage",
  "grundgehalt", "stundenlohn"];
var HDP_PFLICHT = ["anrede", "vorname", "nachname", "geburtsdatum", "geburtsort", "strasse", "hausnummer", "plz", "stadt", "email",
  "bereich", "vertragsart", "befristet", "eintrittsdatum", "wochenstunden"];

function hdpEinrichten() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "hdpAuftraegePruefen").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("hdpAuftraegePruefen").timeBased().everyMinutes(5).create();
  Logger.log("✓ Zeitplan angelegt: alle 5 Minuten wird nach neuen Aufträgen aus der App geschaut.");
}

/** Nur prüfen: anmelden + Formular laden. Legt nichts an. */
function hdpLoginTest() {
  const s = hdpAnmelden();
  Logger.log("✓ Login ok");
  const f = hdpFormularLaden(s);
  const fehlt = HDP_FELDER.filter(n => f.felder.indexOf(n) < 0);
  Logger.log(fehlt.length ? "⚠ Im Formular fehlen Felder: " + fehlt.join(", ") + " – bitte Claude Bescheid geben." : "✓ Formular ok (" + f.felder.length + " Felder, Sicherheits-Token " + (f.csrf ? "da" : "nicht nötig") + ")");
}

/** Läuft alle 5 Minuten. */
function hdpAuftraegePruefen() {
  const it = DriveApp.searchFiles('title contains "' + HDP_AUFTRAG + '" and trashed = false');
  const dateien = [];
  while (it.hasNext()) dateien.push(it.next());
  if (!dateien.length) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // läuft schon
  try {
    let sitzung = null, loginFehler = null;
    for (const datei of dateien) {
      let auftrag = null;
      try { auftrag = JSON.parse(datei.getBlob().getDataAsString("UTF-8")); } catch (e) { }
      let erg;
      if (!auftrag || !auftrag.empId || !(auftrag.felder || auftrag.typ === "dokumente")) erg = { status: "fehler", meldung: "Auftrag nicht lesbar" };
      else {
        try {
          if (!sitzung && !loginFehler) { try { sitzung = hdpAnmelden(); } catch (e) { loginFehler = hdpText(e); } }
          if (loginFehler) erg = { status: "fehler", meldung: loginFehler };
          else if (auftrag.typ === "dokumente") erg = hdpDokumenteHochladen(sitzung, auftrag);
          else if (auftrag.hdpId) erg = { status: "angelegt", hdpId: String(auftrag.hdpId), meldung: "" }; // schon im Portal: nur Zusatzangaben nachtragen
          else erg = hdpAnlegen(sitzung, auftrag.felder);
          // Zusatzangaben (Seite „Mitarbeiter bearbeiten“) nachtragen – ein Fehler hier ändert den Status nicht
          if (!loginFehler && auftrag.typ !== "dokumente" && (erg.status === "angelegt" || erg.status === "vorhanden") && auftrag.ergaenzung && Object.keys(auftrag.ergaenzung).length) {
            try {
              const id = erg.hdpId || hdpIdSuchen(sitzung, auftrag.felder);
              if (id) { erg.hdpId = id; const z = hdpErgaenzen(sitzung, id, auftrag.ergaenzung, auftrag.felder); erg.meldung = (erg.meldung ? erg.meldung + " · " : "") + z; }
            } catch (e2) { erg.meldung = (erg.meldung ? erg.meldung + " · " : "") + "Zusatzangaben nicht eingetragen: " + hdpText(e2); }
          }
        } catch (e) { erg = { status: "fehler", meldung: hdpText(e) }; }
      }
      const aus = { empId: auftrag && auftrag.empId || "", auftrag: auftrag && auftrag.auftrag || "", typ: auftrag && auftrag.typ || "", dokus: erg.dokus || undefined, status: erg.status,
        meldung: erg.meldung || "", hdpId: erg.hdpId || "", zeit: new Date().toISOString() };
      // Ergebnis zurück – die Fahrerangaben werden dabei überschrieben
      datei.setContent(JSON.stringify(aus));
      datei.setName(HDP_ERGEBNIS);
      Logger.log((aus.status === "angelegt" ? "✓ " : "• ") + aus.status + (aus.meldung ? " – " + aus.meldung : ""));
    }
  } finally { lock.releaseLock(); }
}

/* ------------------------------------------------------------------ */

function hdpText(e) { return String(e && e.message || e).slice(0, 200); }

function hdpZugang() {
  const p = PropertiesService.getScriptProperties();
  const u = (p.getProperty("HDP_WEB_USER") || "").trim(), pw = p.getProperty("HDP_WEB_PW") || "";
  if (!u || !pw) throw new Error("Zugangsdaten fehlen – HDP_WEB_USER und HDP_WEB_PW in den Script-Eigenschaften eintragen");
  return { u: u, pw: pw };
}

/** Kleine Sitzung mit Cookies; folgt Weiterleitungen selbst, damit Cookies erhalten bleiben. */
function hdpSitzung() {
  const jar = {};
  function merken(r) {
    const h = r.getAllHeaders(); let sc = h["Set-Cookie"] || h["set-cookie"];
    if (!sc) return; if (!Array.isArray(sc)) sc = [sc];
    sc.forEach(c => { const m = String(c).match(/^\s*([^=;]+)=([^;]*)/); if (m) jar[m[1].trim()] = m[2]; });
  }
  function kopf() { return Object.keys(jar).map(k => k + "=" + jar[k]).join("; "); }
  function abs(u, basis) { if (/^https?:/i.test(u)) return u; if (u.charAt(0) === "/") return HDP_BASIS + u; return basis.replace(/[^\/]*$/, "") + u; }
  function holen(url, opt) {
    opt = opt || {}; let u = abs(url, HDP_BASIS + "/"); let methode = opt.method || "get"; let payload = opt.payload;
    for (let i = 0; i < 6; i++) {
      const h = Object.assign({ "User-Agent": "Mozilla/5.0 (Flottencockpit)", "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8", "Referer": opt.referer || u }, opt.headers || {});
      const c = kopf(); if (c) h.Cookie = c;
      const o = { method: methode, headers: h, followRedirects: false, muteHttpExceptions: true };
      if (payload != null && methode !== "get") o.payload = payload;
      const r = UrlFetchApp.fetch(u, o); merken(r);
      const code = r.getResponseCode();
      if (code >= 300 && code < 400) {
        const h2 = r.getAllHeaders(); const loc = h2.Location || h2.location;
        if (!loc) return { code: code, url: u, text: r.getContentText(), weiter: [] };
        const ziel = abs(String(loc), u);
        if (opt.ohneWeiter) return { code: code, url: u, ziel: ziel, text: "" };
        u = ziel; methode = "get"; payload = null; opt = { referer: u };
        continue;
      }
      return { code: code, url: u, text: r.getContentText() };
    }
    throw new Error("Zu viele Weiterleitungen bei " + url);
  }
  return { holen: holen, jar: jar };
}

function hdpAnmelden() {
  const z = hdpZugang();
  const s = hdpSitzung();
  const seite = s.holen("/login");
  if (seite.code !== 200) throw new Error("HDP-Login-Seite nicht erreichbar (" + seite.code + ")");
  const form = (seite.text.match(/<form[\s\S]*?<\/form>/i) || [seite.text])[0];
  const daten = {};
  // versteckte Felder (z. B. csrf_token) übernehmen
  (form.match(/<input[^>]*>/gi) || []).forEach(inp => {
    const n = (inp.match(/\bname=["']([^"']+)["']/i) || [])[1]; if (!n) return;
    const typ = ((inp.match(/\btype=["']([^"']+)["']/i) || [])[1] || "text").toLowerCase();
    const v = (inp.match(/\bvalue=["']([^"']*)["']/i) || [])[1] || "";
    if (typ === "hidden") daten[n] = hdpEntity(v);
    else if (typ === "password") daten[n] = z.pw;
    else if (typ === "checkbox") { if (/remember|merken/i.test(n)) daten[n] = v || "y"; }
    else if (typ === "text" || typ === "email") daten[n] = z.u;
  });
  if (!Object.keys(daten).some(k => daten[k] === z.pw)) { daten.username = z.u; daten.password = z.pw; }
  const ziel = ((form.match(/<form[^>]*\baction=["']([^"']*)["']/i) || [])[1]) || "/login";
  const r = s.holen(ziel || "/login", { method: "post", payload: daten, referer: HDP_BASIS + "/login", ohneWeiter: true });
  if (!(r.code >= 300 && r.code < 400) || /\/login\b/i.test(r.ziel || "")) {
    const m = hdpMeldung(r.text);
    throw new Error("HDP-Login fehlgeschlagen" + (m ? ": " + m : " – Benutzername/Passwort prüfen"));
  }
  s.holen(r.ziel); // Startseite einmal laden (setzt ggf. weitere Cookies)
  return s;
}

function hdpFormularLaden(s) {
  const r = s.holen(HDP_NEU_PFAD);
  if (r.code !== 200 || /\/login\b/i.test(r.url)) throw new Error("Formular „Mitarbeiter anlegen“ nicht erreichbar (" + r.code + ")");
  const csrf = hdpEntity((r.text.match(/<meta[^>]*name=["']csrf-token["'][^>]*content=["']([^"']+)["']/i) || r.text.match(/name=["']csrf_token["'][^>]*value=["']([^"']+)["']/i) || [])[1] || "");
  const form = (r.text.match(/<form[^>]*id=["']MitarbeiterForm["'][\s\S]*?<\/form>/i) || [r.text])[0];
  const felder = []; (form.match(/\bname=["']([a-z_]+)["']/gi) || []).forEach(x => { const n = x.replace(/^name=["']|["']$/gi, ""); if (felder.indexOf(n) < 0) felder.push(n); });
  return { csrf: csrf, felder: felder, text: r.text };
}

/** Legt einen Mitarbeiter an. Gibt {status:"angelegt"|"vorhanden"|"fehler", meldung, hdpId} zurück. */
function hdpAnlegen(s, f) {
  const fehlt = HDP_PFLICHT.filter(k => !String(f[k] == null ? "" : f[k]).trim());
  if (fehlt.length) return { status: "fehler", meldung: "Pflichtangaben fehlen: " + fehlt.join(", ") };
  // schon vorhanden? (Doppelte vermeiden, falls der Auftrag zweimal kommt)
  const liste = s.holen("/zentrale/mitarbeiter/");
  if (liste.code === 200 && hdpSchonDa(liste.text, f.vorname, f.nachname)) return { status: "vorhanden", meldung: "Mitarbeiter mit diesem Namen gibt es bei HDP schon – nicht doppelt angelegt" };
  const form = hdpFormularLaden(s);
  const daten = {};
  HDP_FELDER.forEach(k => { if (f[k] != null && String(f[k]) !== "") daten[k] = String(f[k]); });
  if (!daten.land) daten.land = "Deutschland";
  // „Befristung“: Wert der Auswahl über ihre Beschriftung bestimmen (nicht blind „1“/„0“ annehmen)
  try { const sm = String(form.text).match(/<select[^>]*name=["']befristet["'][^>]*>([\s\S]*?)<\/select>/i);
    if (sm && (f.befristet === "1" || f.befristet === "0")) { const ore = /<option([^>]*)>([\s\S]*?)(?=<\/option>|<option|$)/gi; let om;
      while ((om = ore.exec(sm[1]))) { if (hdpLabelNorm(om[2]) === (f.befristet === "1" ? "befristet" : "unbefristet")) { daten.befristet = hdpEntity((om[1].match(/\bvalue=["']([^"']*)["']/i) || [])[1] || daten.befristet); break; } } } } catch (e) { }
  if (form.csrf) daten.csrf_token = form.csrf;
  daten.action = "speichern";
  const r = s.holen(HDP_NEU_PFAD, { method: "post", payload: daten, referer: HDP_BASIS + HDP_NEU_PFAD, ohneWeiter: true,
    headers: Object.assign({ "Origin": HDP_BASIS }, form.csrf ? { "X-CSRFToken": form.csrf } : {}) });
  if (r.code >= 300 && r.code < 400 && !/\/neu\b|\/login\b/i.test(r.ziel || "")) {
    const id = ((r.ziel || "").match(/\/mitarbeiter\/(\d+)/) || [])[1] || "";
    // Gegenprobe: steht der Name jetzt in der Liste?
    let ok = !!id;
    if (!ok) { const l2 = s.holen("/zentrale/mitarbeiter/"); ok = l2.code === 200 && hdpSchonDa(l2.text, f.vorname, f.nachname); }
    return ok ? { status: "angelegt", hdpId: id } : { status: "fehler", meldung: "HDP hat gespeichert, aber der Mitarbeiter ist in der Liste nicht zu finden – bitte im Portal nachsehen" };
  }
  const m = hdpMeldung(r.text);
  return { status: "fehler", meldung: "HDP hat nicht gespeichert (" + r.code + ")" + (m ? ": " + m : "") };
}

/* ------------------------------------------------------------------ */
// Zusatzangaben: Seite /zentrale/mitarbeiter/<Nr>/bearbeiten (Steuer & SV, Bank, Führerschein, P-Schein)
// Zuordnung über die BESCHRIFTUNG der Felder (so sind die internen Feldnamen egal). Vorhandene Werte werden NICHT überschrieben,
// das Portal-Wort „None“ in leeren Feldern wird beim Speichern zu leer.
var HDP_ZUSATZ_LABELS = {
  steuer_id: ["steuerid"], sv_nummer: ["svnummer", "sozialversicherungsnummer"], krankenkasse: ["krankenkasse"], kk_nr: ["kknr", "krankenkassennr"],
  kontoinhaber: ["kontoinhaber"], iban: ["iban"], bic: ["bic"], bank: ["bank"],
  fs_nr: ["fsnr", "fuhrerscheinnr"], klassen: ["klassen"], fs_ausgestellt: ["ausgestellt"], fs_gueltig: ["gultigbis"],
  pschein_nr: ["pscheinnr"], pschein_behoerde: ["pscheinbehorde"], pschein_von: ["pscheinvon"], pschein_bis: ["pscheinbis"]
};
function hdpLabelNorm(t) { return hdpNorm(hdpEntity(String(t || "").replace(/<[^>]+>/g, " "))).replace(/[^a-z0-9]/g, ""); }

/** Liest die Bearbeiten-Seite: Liste der Steuerelemente (name, typ, wert, beschriftung) + Formularziel. */
function hdpBearbeitenLesen(s, id) {
  const url = "/zentrale/mitarbeiter/" + id + "/bearbeiten";
  const r = s.holen(url);
  if (r.code !== 200 || /\/login\b/i.test(r.url)) throw new Error("Seite „Mitarbeiter bearbeiten“ nicht erreichbar (" + r.code + ")");
  const html = r.text;
  const formen = html.match(/<form[\s\S]*?<\/form>/gi) || [html];
  const form = formen.sort((a, b) => b.length - a.length)[0];
  const aktion = ((form.match(/<form[^>]*\baction=["']([^"']*)["']/i) || [])[1]) || url;
  const labels = []; // {pos, forId, text}
  let m; const lre = /<label([^>]*)>([\s\S]*?)<\/label>/gi;
  while ((m = lre.exec(form))) labels.push({ pos: m.index, forId: (m[1].match(/\bfor=["']([^"']+)["']/i) || [])[1] || "", text: hdpLabelNorm(m[2]) });
  const ctr = []; const cre = /<(input|select|textarea)\b([^>]*)>/gi;
  while ((m = cre.exec(form))) {
    const tag = m[1].toLowerCase(), attr = m[2], pos = m.index;
    const name = (attr.match(/\bname=["']([^"']+)["']/i) || [])[1]; if (!name) continue;
    const typ = tag === "input" ? ((attr.match(/\btype=["']([^"']+)["']/i) || [])[1] || "text").toLowerCase() : tag;
    const idA = (attr.match(/\bid=["']([^"']+)["']/i) || [])[1] || "";
    let wert = "";
    if (tag === "input") wert = hdpEntity((attr.match(/\bvalue=["']([^"']*)["']/i) || [])[1] || "");
    else if (tag === "textarea") { const t = form.slice(cre.lastIndex).match(/^([\s\S]*?)<\/textarea>/i); wert = t ? hdpEntity(t[1]).trim() : ""; }
    else { const blk = (form.slice(cre.lastIndex).match(/^([\s\S]*?)<\/select>/i) || [, ""])[1]; const opts = blk.match(/<option[^>]*>/gi) || [];
      const sel = opts.filter(o => /\bselected\b/i.test(o))[0] || opts[0] || ""; wert = hdpEntity((sel.match(/\bvalue=["']([^"']*)["']/i) || [])[1] || "");
      var optListe = []; const ore = /<option([^>]*)>([\s\S]*?)(?=<\/option>|<option|$)/gi; let om;
      while ((om = ore.exec(blk))) optListe.push({ wert: hdpEntity((om[1].match(/\bvalue=["']([^"']*)["']/i) || [])[1] || ""), text: hdpLabelNorm(om[2]) }); }
    const checked = /\bchecked\b/i.test(attr);
    let lab = ""; if (idA) { const l = labels.filter(x => x.forId === idA)[0]; if (l) lab = l.text; }
    if (!lab) { const vor = labels.filter(x => x.pos < pos); if (vor.length) lab = vor[vor.length - 1].text; }
    ctr.push({ name: name, typ: typ, wert: wert, checked: checked, label: lab, pos: pos, opts: tag === "select" ? optListe : null });
  }
  return { url: url, aktion: aktion, ctr: ctr, html: html };
}

/** Trägt die Zusatzangaben ein. Gibt eine kurze Meldung zurück. */
function hdpErgaenzen(s, id, z, f) {
  const b = hdpBearbeitenLesen(s, id);
  // Sicherung: nur schreiben, wenn auf der Seite wirklich dieser Mitarbeiter steht (Vor- und Nachname müssen übereinstimmen)
  if (f) {
    const wertVon = (n) => ((b.ctr.filter(x => x.name === n)[0]) || {}).wert || "";
    if (hdpNorm(wertVon("vorname")) !== hdpNorm(f.vorname) || hdpNorm(wertVon("nachname")) !== hdpNorm(f.nachname)) throw new Error("HDP-Nr. " + id + " gehört zu " + wertVon("vorname") + " " + wertVon("nachname") + " – nichts geschrieben");
  }
  const daten = {}; const gesetzt = []; const schonDa = [];
  const leer = (v) => { const t = String(v == null ? "" : v).trim(); return !t || /^none$/i.test(t); };
  b.ctr.forEach(c => {
    if (c.typ === "submit" || c.typ === "button" || c.typ === "file" || c.typ === "image") return;
    if ((c.typ === "checkbox" || c.typ === "radio") && !c.checked) return;
    daten[c.name] = leer(c.wert) ? "" : c.wert;
  });
  const diag = []; // Diagnose je Feld: App schickt (ja/nein) · Portal-Feld gefunden · Portal-Wert leer/gefüllt
  Object.keys(HDP_ZUSATZ_LABELS).forEach(k => {
    const hat = !(z[k] == null || String(z[k]).trim() === "");
    if (!hat) { diag.push(k + ":App-leer"); return; }
    const c = b.ctr.filter(x => HDP_ZUSATZ_LABELS[k].indexOf(x.label) >= 0 && x.typ !== "hidden")[0];
    if (!c) { diag.push(k + ":kein-Feld"); return; }
    if (!leer(c.wert)) { schonDa.push(k); diag.push(k + ":Portal-gefüllt(" + String(c.wert).length + "Z)"); return; }
    daten[c.name] = String(z[k]).slice(0, 80); gesetzt.push(k); diag.push(k + ":setze"); // lange Texte (z. B. Behörde) könnten das Speichern ablehnen
  });
  Logger.log("Zusatz-Diagnose: " + diag.join(" | "));
  // Befristung: die App ist hier maßgeblich (wird auch überschrieben). Wert über die BESCHRIFTUNG der Auswahl wählen („Befristet“ / „Unbefristet“)
  const bef = b.ctr.filter(x => x.name === "befristet")[0], befBis = b.ctr.filter(x => x.name === "befristet_bis")[0];
  const befZiel = []; // {name, wert} zur Gegenprobe
  if (bef && (z.befristet === "1" || z.befristet === "0")) {
    let wunsch = bef.opts && bef.opts.filter(o => o.text === (z.befristet === "1" ? "befristet" : "unbefristet"))[0];
    const wV = wunsch ? wunsch.wert : z.befristet;
    if (String(bef.wert) !== String(wV)) { daten[bef.name] = wV; gesetzt.push("befristet"); }
    befZiel.push({ name: bef.name, wert: wV });
    if (befBis) { const bis = z.befristet === "1" ? String(z.befristet_bis || "") : ""; if (String(befBis.wert) !== bis && !(leer(befBis.wert) && !bis)) { daten[befBis.name] = bis; gesetzt.push("befristet_bis"); } befZiel.push({ name: befBis.name, wert: bis }); }
  }
  if (!gesetzt.length) return (schonDa.length ? "Zusatzangaben waren im Portal schon eingetragen" : "Zusatzangaben: keine passenden Felder gefunden") + " [" + diag.join(" ") + "]";
  const csrf = (b.ctr.filter(x => /csrf/i.test(x.name))[0] || {}).wert || "";
  if (csrf && !daten[(b.ctr.filter(x => /csrf/i.test(x.name))[0] || {}).name]) daten[(b.ctr.filter(x => /csrf/i.test(x.name))[0] || {}).name] = csrf;
  if (!daten.action) daten.action = "speichern";
  const ziel = b.aktion || b.url;
  const r = s.holen(ziel, { method: "post", payload: daten, referer: HDP_BASIS + b.url, ohneWeiter: true,
    headers: Object.assign({ "Origin": HDP_BASIS }, csrf ? { "X-CSRFToken": csrf } : {}) });
  if (r.code >= 300 && r.code < 400 && !/\/login\b/i.test(r.ziel || "")) {
    // Gegenprobe: Seite neu laden und nachsehen, ob die Werte wirklich gespeichert sind (ein Redirect allein beweist das nicht)
    const nach = hdpBearbeitenLesen(s, id); let ok = 0; const fehlend = [];
    let befOffen = false;
    gesetzt.forEach(k => {
      if (k === "befristet" || k === "befristet_bis") { const bz = befZiel.filter(x => x.name === k)[0]; const c = bz && nach.ctr.filter(x => x.name === bz.name)[0];
        if (c && String(c.wert) === String(bz.wert)) ok++; else befOffen = true; return; } // Befristung: das HDP-Portal übernimmt sie nicht zuverlässig – getrennt melden
      const c = nach.ctr.filter(x => HDP_ZUSATZ_LABELS[k].indexOf(x.label) >= 0 && x.typ !== "hidden")[0];
      if (c && !leer(c.wert)) ok++; else fehlend.push(k); });
    const BEF_HINWEIS = "Befristung vom Portal nicht übernommen – bitte im Portal von Hand auf „Befristet“ stellen";
    const echt = gesetzt.filter(k => k !== "befristet" && k !== "befristet_bis").length;
    if (!fehlend.length) { if (echt === 0 && befOffen) return BEF_HINWEIS; return "Zusatzangaben eingetragen und geprüft (" + echt + " Felder)" + (befOffen ? " · " + BEF_HINWEIS : ""); }
    const fl = s.holen(r.ziel || b.url); const mm = hdpMeldung(fl.text);
    throw new Error("HDP hat die Zusatzangaben nicht übernommen (nach dem Speichern leer: " + fehlend.join(", ") + ")" + (mm ? " – Meldung: " + mm : "") + " [Weiterleitung nach " + String(r.ziel || "").replace(HDP_BASIS, "") + "]");
  }
  const m = hdpMeldung(r.text);
  throw new Error("HDP hat die Zusatzangaben nicht gespeichert (" + r.code + ")" + (m ? ": " + m : ""));
}

/** Sucht die HDP-Nummer eines Mitarbeiters in der Liste (für Fälle „war schon vorhanden“). */
function hdpIdSuchen(s, f) {
  const liste = s.holen("/zentrale/mitarbeiter/");
  if (liste.code !== 200) return "";
  const html = String(liste.text);
  const vn = hdpNorm(f.vorname), nn = hdpNorm(f.nachname);
  const txt = (a, b) => hdpNorm(hdpEntity(html.slice(a, b).replace(/<[^>]+>/g, " ")));
  const re = /\/zentrale\/mitarbeiter\/(\d+)/g; const pos = []; let m;
  while ((m = re.exec(html))) pos.push({ id: m[1], p: m.index });
  // Links gleicher Nummer zu Gruppen zusammenfassen (Ansehen / Bearbeiten / Ordner)
  const grp = [];
  pos.forEach(x => { const l = grp[grp.length - 1]; if (l && l.id === x.id) l.ende = x.p; else grp.push({ id: x.id, anf: x.p, ende: x.p }); });
  // Kandidaten: der Name steht VOR oder NACH den Links der Nummer (je nach Aufbau der Liste) – hier kann ein Nachbar mitgetroffen werden
  const kand = [];
  grp.forEach((g, i) => {
    const vorher = i ? grp[i - 1].ende : 0, nachher = i + 1 < grp.length ? grp[i + 1].anf : Math.min(html.length, g.ende + 3000);
    const fenster = [txt(vorher, g.ende + 1), txt(g.anf, nachher)];
    if (fenster.some(t => t.indexOf(vn) >= 0 && t.indexOf(nn) >= 0) && kand.indexOf(g.id) < 0) kand.push(g.id);
  });
  // Entscheidend ist der Name auf der Bearbeiten-Seite selbst; bei mehreren Treffern (doppelter Name) die höchste, neueste Nummer
  kand.sort((a, b) => Number(b) - Number(a));
  for (const id of kand) { try { if (hdpNameStimmt(hdpBearbeitenLesen(s, id), f)) return id; } catch (e) { } }
  return "";
}

/** Prüft auf der Bearbeiten-Seite, ob Vor- und Nachname zum Auftrag passen. */
function hdpNameStimmt(b, f) {
  const wertVon = (n) => ((b.ctr.filter(x => x.name === n)[0]) || {}).wert || "";
  return hdpNorm(wertVon("vorname")) === hdpNorm(f.vorname) && hdpNorm(wertVon("nachname")) === hdpNorm(f.nachname);
}

/** NUR LESEN: zeigt, welche Felder die Seite „Mitarbeiter bearbeiten“ hat und welche davon das Skript füllen würde. */
function hdpBearbeitenTest() {
  const s = hdpAnmelden();
  const liste = s.holen("/zentrale/mitarbeiter/");
  const id = ((String(liste.text).match(/\/zentrale\/mitarbeiter\/(\d+)/) || [])[1]) || "";
  if (!id) throw new Error("Kein Mitarbeiter in der HDP-Liste gefunden");
  const b = hdpBearbeitenLesen(s, id);
  Logger.log("Seite: " + b.url + " → Formularziel: " + b.aktion);
  b.ctr.forEach(c => { if (c.typ !== "hidden") Logger.log("• " + (c.label || "?") + " | name=" + c.name + " | " + c.typ + " | Wert: " + (c.wert ? "ja" : "leer")); });
  b.ctr.forEach(c => { if (c.opts && /befristet|vertragsart|status/.test(c.name)) Logger.log("Auswahl " + c.name + ": " + c.opts.map(o => o.wert + "=" + o.text).join(", ") + " (aktuell " + c.wert + ")"); });
  Object.keys(HDP_ZUSATZ_LABELS).forEach(k => { const c = b.ctr.filter(x => HDP_ZUSATZ_LABELS[k].indexOf(x.label) >= 0 && x.typ !== "hidden")[0]; Logger.log((c ? "✓ " : "✗ ") + k + (c ? " → " + c.name : " – kein Feld mit dieser Beschriftung")); });
}

function hdpNorm(t) { return String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/\s+/g, " ").trim(); }
function hdpSchonDa(html, vn, nn) {
  const t = hdpNorm(hdpEntity(String(html).replace(/<[^>]+>/g, " ")));
  const v = hdpNorm(vn), n = hdpNorm(nn);
  if (!v || !n) return false;
  return t.indexOf(v + " " + n) >= 0 || t.indexOf(n + ", " + v) >= 0 || t.indexOf(n + " " + v) >= 0;
}
function hdpEntity(t) { return String(t || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " "); }
/** Fehlermeldung aus der HDP-Seite herauslesen (Flash-Meldung). */
function hdpMeldung(html) {
  const s = String(html || "");
  const t = s.match(/(?:showToast|toast|flash|notify|alert)\w*\(\s*["'`]([^"'`]{3,200})["'`]/i);
  if (t) return hdpEntity(t[1]).trim().slice(0, 160);
  const m = s.match(/<div[^>]*class=["'][^"']*(?:alert|flash|error|danger|toast)[^"']*["'][^>]*>([\s\S]{0,600}?)<\/div>/i);
  if (!m) return "";
  return hdpEntity(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 160);
}

/* ------------------------------------------------------------------ */
// DOKUMENT-UPLOAD, SCHRITT 1: Diagnose. Nur LESEN – es wird nichts hochgeladen oder geändert.
// Zeigt, wie die Dokument-Seite eines Mitarbeiters im HDP-Portal aufgebaut ist (Formulare, Datei-Felder, Auswahllisten, Links),
// damit der Upload danach passgenau gebaut werden kann. Optional in den Script-Eigenschaften HDP_TEST_ID = HDP-Nr. eines Fahrers setzen
// (sonst wird der erste Mitarbeiter der Liste genommen).
function hdpDokuTest() {
  const s = hdpAnmelden();
  let id = (PropertiesService.getScriptProperties().getProperty("HDP_TEST_ID") || "").trim();
  if (!id) { const liste = s.holen("/zentrale/mitarbeiter/"); id = ((String(liste.text).match(/\/zentrale\/mitarbeiter\/(\d+)/) || [])[1]) || ""; }
  if (!id) throw new Error("Kein Mitarbeiter in der HDP-Liste gefunden");
  Logger.log("Mitarbeiter-Nr. " + id);
  const gesehen = {};
  const seiten = ["/zentrale/mitarbeiter/" + id, "/zentrale/mitarbeiter/" + id + "/bearbeiten"];
  while (seiten.length && Object.keys(gesehen).length < 8) {
    const pfad = seiten.shift(); if (gesehen[pfad]) continue; gesehen[pfad] = 1;
    const r = s.holen(pfad);
    Logger.log("── Seite " + pfad + " (" + r.code + ")");
    if (r.code !== 200) continue;
    const t = String(r.text);
    // Links zu Dokument-/Upload-Seiten
    const links = {}; (t.match(/<a[^>]*href=["'][^"']+["'][^>]*>[\s\S]*?<\/a>/gi) || []).forEach(a => {
      const h = hdpEntity((a.match(/href=["']([^"']+)["']/i) || [])[1] || ""); const txt = hdpEntity(a.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (/dokument|upload|datei|unterlagen|hochlad/i.test(h + " " + txt)) links[h] = txt; });
    Object.keys(links).forEach(h => { Logger.log("  Link: " + links[h].slice(0, 60) + " → " + h); if (/^\/zentrale\/mitarbeiter\/\d+/.test(h) && !/^\/zentrale\/mitarbeiter\/\d+\/?$/.test(h) === false) { } if (/^\/zentrale\/mitarbeiter\/\d+\//.test(h) && !/loeschen|delete|logout/i.test(h)) seiten.push(h.split("#")[0]); });
    // Formulare
    (t.match(/<form[\s\S]*?<\/form>/gi) || []).forEach((f, i) => {
      const kopf = (f.match(/<form[^>]*>/i) || [""])[0];
      const hat = /type=["']file["']/i.test(f);
      if (!hat && !/dokument|upload|datei/i.test(kopf + f.slice(0, 600))) return;
      Logger.log("  Formular " + (i + 1) + ": " + kopf.replace(/\s+/g, " ").slice(0, 200));
      (f.match(/<(input|select|textarea)[^>]*>/gi) || []).forEach(c => {
        const n = (c.match(/\bname=["']([^"']+)["']/i) || [])[1]; if (!n) return;
        const typ = ((c.match(/\btype=["']([^"']+)["']/i) || [])[1] || (/^<select/i.test(c) ? "select" : "text")).toLowerCase();
        if (typ === "hidden") { Logger.log("    • " + n + " | hidden" + (/csrf/i.test(n) ? " (Sicherheits-Token)" : " = " + hdpEntity((c.match(/\bvalue=["']([^"']*)["']/i) || [])[1] || "").slice(0, 40))); return; }
        Logger.log("    • " + n + " | " + typ + (typ === "file" ? " | accept=" + ((c.match(/\baccept=["']([^"']*)["']/i) || [])[1] || "-") : ""));
      });
      (f.match(/<select[\s\S]*?<\/select>/gi) || []).forEach(sel => {
        const n = (sel.match(/\bname=["']([^"']+)["']/i) || [])[1];
        const opts = []; sel.replace(/<option([^>]*)>([\s\S]*?)(?=<\/option>|<option|$)/gi, (m, a, x) => { opts.push(((a.match(/\bvalue=["']([^"']*)["']/i) || [])[1] || "") + "=" + hdpEntity(x.replace(/<[^>]+>/g, "")).trim()); return ""; });
        Logger.log("    Auswahl " + n + ": " + opts.join(" | ").slice(0, 600)); });
    });
    // bereits vorhandene Dokumente (Dateinamen/Links)
    const dl = (t.match(/href=["'][^"']*(?:download|datei|dokument|uploads?)[^"']*["']/gi) || []).slice(0, 8); dl.forEach(x => Logger.log("  vorhanden: " + x));
  }
  Logger.log("Fertig – nichts wurde verändert.");
}

// DOKUMENT-UPLOAD, SCHRITT 2: Diagnose. Nur LESEN. Zeigt, welche Dokumentarten die Seite kennt (Werte für „dokument_typ“) und was schon hochgeladen ist.
function hdpDokuTest2() {
  const s = hdpAnmelden();
  let id = (PropertiesService.getScriptProperties().getProperty("HDP_TEST_ID") || "").trim();
  if (!id) { const liste = s.holen("/zentrale/mitarbeiter/"); id = ((String(liste.text).match(/\/zentrale\/mitarbeiter\/(\d+)/) || [])[1]) || ""; }
  const r = s.holen("/zentrale/mitarbeiter/" + id + "/dokumente");
  Logger.log("Mitarbeiter-Nr. " + id + " · Seite " + r.code + " · " + String(r.text).length + " Zeichen");
  const t = String(r.text);
  const kurz = (x, n) => hdpEntity(String(x).replace(/\s+/g, " ")).slice(0, n || 220);
  // Elemente mit Dokumentart (data-*, onclick)
  const gef = {};
  (t.match(/<[^>]+(?:data-(?:typ|type|dokument|doc|art)[a-z-]*|onclick=["'][^"']*(?:typ|dokument|upload|modal)[^"']*)[^>]*>[\s\S]{0,80}/gi) || []).forEach(x => { const k = kurz(x, 260); if (!gef[k]) { gef[k] = 1; Logger.log("  Element: " + k); } });
  // Stellen im Skriptteil, die dokument_typ / datei_vorne setzen
  ["dokument_typ", "custom_titel", "datei_vorne", "gueltig_bis", "uploadForm"].forEach(w => {
    let i = -1, n = 0; while ((i = t.indexOf(w, i + 1)) >= 0 && n < 4) { n++; Logger.log("  «" + w + "» …" + kurz(t.slice(Math.max(0, i - 140), i + 220), 360) + "…"); }
  });
  // Überschriften/Karten (Dokumentplätze) und vorhandene Dateien
  (t.match(/<(?:h[2-6]|button|label|option|th)[^>]*>[\s\S]*?<\/(?:h[2-6]|button|label|option|th)>/gi) || []).slice(0, 60).forEach(x => { const k = kurz(x.replace(/<[^>]+>/g, " "), 80).trim(); if (k) Logger.log("  Text: " + k + (/data-|value=/i.test(x) ? "   ← " + kurz((x.match(/(?:data-[a-z-]+|value)=["'][^"']*["']/gi) || []).join(" "), 120) : "")); });
  Logger.log("Fertig – nichts wurde verändert.");
}

// DOKUMENT-UPLOAD, SCHRITT 3: Diagnose. Nur LESEN. Zeigt den Seitencode, der beim Hochladen läuft (welche Arten Vorder-/Rückseite brauchen, wohin gesendet wird, was zurückkommt).
function hdpDokuTest3() {
  const s = hdpAnmelden();
  let id = (PropertiesService.getScriptProperties().getProperty("HDP_TEST_ID") || "").trim();
  if (!id) { const liste = s.holen("/zentrale/mitarbeiter/"); id = ((String(liste.text).match(/\/zentrale\/mitarbeiter\/(\d+)/) || [])[1]) || ""; }
  const t = String(s.holen("/zentrale/mitarbeiter/" + id + "/dokumente").text);
  const block = (start, n) => { const i = t.indexOf(start); if (i < 0) { Logger.log("(nicht gefunden: " + start + ")"); return; } const x = t.slice(i, i + n).replace(/\s+/g, " "); for (let k = 0; k < x.length; k += 900) Logger.log(x.slice(k, k + 900)); };
  Logger.log("── openUpload"); block("function openUpload", 2200);
  Logger.log("── Submit"); block("getElementById('uploadForm').addEventListener('submit'", 2600);
  Logger.log("── fileSelectedDual"); block("function fileSelectedDual", 900);
  Logger.log("Fertig – nichts wurde verändert.");
}

/* ------------------------------------------------------------------ */
// DOKUMENT-UPLOAD: lädt Dateien in „Dokumente → Verwalten“ des Fahrers hoch (Formular der Seite: POST /zentrale/mitarbeiter/api/<Nr>/dokument).
// Die Dateien holt das Skript aus dem Briefkasten (Cloudflare), die App gibt im Auftrag nur die Datei-Nummern mit:
//   {typ:"dokumente", empId, auftrag, hdpId, name:"Vorname Nachname", dokumente:[{slot:"fuehrerschein", titel:"", gueltig_bis:"2030-01-31", dateien:[{id, name}]}]}
// slot = personalausweis | fuehrerschein | p_schein | krankenkassenkarte | bankkarte | arbeitsvertrag | sonstige
// Arten mit Vorder-/Rückseite (Liste steht im Seitencode „dualUploadTypes“): 1. Datei → vorne, 2. Datei → hinten.
// Alle anderen Arten: jede Datei einzeln.
var HDP_SIGN_SERVER = "https://unterschriften.mr-benz33.workers.dev";
var HDP_SLOTS_OK = ["personalausweis", "fuehrerschein", "p_schein", "krankenkassenkarte", "bankkarte", "arbeitsvertrag", "sonstige"];

function hdpDateiLaden(id) {
  if (!/^[0-9a-f]{32}$/.test(String(id || ""))) throw new Error("ungültige Datei-Nr.");
  const r = UrlFetchApp.fetch(HDP_SIGN_SERVER + "/auftrag/" + id, { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error("Datei nicht mehr im Briefkasten");
  const j = JSON.parse(r.getContentText()); const name = String(j.name || "datei.pdf");
  const mime = /\.png$/i.test(name) ? "image/png" : /\.jpe?g$/i.test(name) ? "image/jpeg" : "application/pdf";
  return Utilities.newBlob(Utilities.base64Decode(j.pdf), mime, name);
}

function hdpDokumenteHochladen(s, a) {
  const id = String(a.hdpId || "").replace(/\D/g, "");
  if (!id) return { status: "fehler", meldung: "HDP-Nummer fehlt – den Fahrer zuerst an HDP übertragen" };
  const dok = Array.isArray(a.dokumente) ? a.dokumente : [];
  if (!dok.length) return { status: "fehler", meldung: "Keine Dokumente im Auftrag" };
  const pfad = "/zentrale/mitarbeiter/" + id + "/dokumente";
  const seite = s.holen(pfad);
  if (seite.code !== 200) return { status: "fehler", meldung: "Dokument-Seite nicht erreichbar (" + seite.code + ")" };
  const t = String(seite.text), tn = hdpNorm(hdpEntity(t.replace(/<[^>]+>/g, " ")));
  // Sicherheitsprüfung: die Seite muss zu diesem Fahrer gehören
  const teile = hdpNorm(a.name || "").split(" ").filter(x => x.length > 1);
  if (teile.length && !teile.every(x => tn.indexOf(x) >= 0)) return { status: "fehler", meldung: "HDP-Nr. " + id + " gehört nicht zu " + a.name + " – nichts hochgeladen" };
  const csrf = hdpEntity((t.match(/name=["']csrf_token["'][^>]*value=["']([^"']+)["']/i) || t.match(/value=["']([^"']+)["'][^>]*name=["']csrf_token["']/i) || [])[1] || "");
  if (!csrf) return { status: "fehler", meldung: "Sicherheits-Token auf der Dokument-Seite nicht gefunden" };
  const dm = t.match(/dualUploadTypes\s*=\s*\[([^\]]*)\]/); const dual = dm ? (dm[1].match(/["']([a-z_]+)["']/g) || []).map(x => x.replace(/["']/g, "")) : ["personalausweis", "fuehrerschein", "krankenkassenkarte"];
  const zaehl = (x) => (String(x).match(/deleteDokument\w*\(/g) || []).length;
  const vorher = zaehl(t);
  const dokus = []; let ok = 0;
  dok.forEach(d => {
    const slot = String(d.slot || "");
    if (HDP_SLOTS_OK.indexOf(slot) < 0) { dokus.push({ slot: slot, ok: false, meldung: "unbekannte Dokumentart" }); return; }
    try {
      const dateien = (d.dateien || []).slice(0, 6).map(f => hdpDateiLaden(f.id));
      if (!dateien.length) throw new Error("keine Datei");
      const sende = (felder) => {
        const payload = Object.assign({ csrf_token: csrf, dokument_typ: slot, custom_titel: slot === "sonstige" ? String(d.titel || "Sonstige Unterlagen") : "" }, felder);
        if (d.gueltig_bis) payload.gueltig_bis = String(d.gueltig_bis);
        const r = s.holen("/zentrale/mitarbeiter/api/" + id + "/dokument", { method: "post", payload: payload, referer: HDP_BASIS + pfad, ohneWeiter: true,
          headers: { "Origin": HDP_BASIS, "X-Requested-With": "XMLHttpRequest", "X-CSRFToken": csrf } });
        if (!(r.code >= 200 && r.code < 400) || /\/login\b/i.test(r.ziel || "")) throw new Error("HDP hat nicht gespeichert (" + r.code + ")" + (hdpMeldung(r.text) ? ": " + hdpMeldung(r.text) : ""));
      };
      if (dual.indexOf(slot) >= 0) { const f = { datei_vorne: dateien[0] }; let hinweis = "";
        // Das Portal verlangt bei diesen Arten beide Seiten; liegt nur eine vor, wird sie für beide Felder benutzt
        if (dateien[1]) f.datei_hinten = dateien[1]; else { f.datei_hinten = dateien[0].copyBlob(); hinweis = " (nur 1 Seite vorhanden – für Vorder- und Rückseite benutzt)"; }
        sende(f); dokus.push({ slot: slot, ok: true, meldung: dateien.length + " Datei(en)" + hinweis }); ok++; return; }
      else dateien.forEach(b => sende({ datei: b }));
      dokus.push({ slot: slot, ok: true, meldung: dateien.length + " Datei(en)" }); ok++;
    } catch (e) { dokus.push({ slot: slot, ok: false, meldung: hdpText(e) }); }
  });
  // Gegenprobe: mehr Einträge auf der Seite als vorher?
  const nachher = zaehl(s.holen(pfad).text);
  const meldung = ok + " von " + dok.length + " Dokumentarten hochgeladen · Einträge im Portal: " + vorher + " → " + nachher;
  return { status: ok === dok.length ? "dokumente" : ok ? "teilweise" : "fehler", meldung: meldung, hdpId: id, dokus: dokus };
}

/** Test ohne Hochladen: lädt die Dokument-Seite, prüft Token und Fahrer-Name, zeigt die Arten mit Vorder-/Rückseite. */
function hdpDokuUploadTest() {
  const s = hdpAnmelden();
  let id = (PropertiesService.getScriptProperties().getProperty("HDP_TEST_ID") || "").trim();
  if (!id) { const liste = s.holen("/zentrale/mitarbeiter/"); id = ((String(liste.text).match(/\/zentrale\/mitarbeiter\/(\d+)/) || [])[1]) || ""; }
  const t = String(s.holen("/zentrale/mitarbeiter/" + id + "/dokumente").text);
  const dm = t.match(/dualUploadTypes\s*=\s*\[([^\]]*)\]/);
  Logger.log("Mitarbeiter-Nr. " + id + " · Token " + (/name=["']csrf_token["']/.test(t) ? "ok" : "FEHLT") + " · Vorder-/Rückseite bei: " + (dm ? dm[1].replace(/\s+/g, " ") : "(Liste nicht gefunden – Standard wird benutzt)") + " · Einträge: " + (t.match(/deleteDokument\w*\(/g) || []).length);
  Logger.log("Fertig – nichts wurde verändert.");
}
