# Übergabe für neue Chats – Demo KI Flottencockpit

Stand: 02.12.2026 (Artifact-Version 415). Ein neuer Chat liest zuerst `CLAUDE.md` (feste Regeln) und dann diese Datei.

## Wo liegt was
- **App:** https://claude.ai/artifact/CeDZHwhEXYFg3ZJCs92yJi – eine einzige HTML-Datei (React 18 UMD + htm).
  Die Datei liegt NICHT im Repository. Neuer Chat: mit dem Artifact-Tool `action: "read"` laden,
  als `/home/user/personalverwaltung/personalakte.html` speichern, dort bearbeiten und an dieselbe URL veröffentlichen.
- **Fähigkeiten der Seite:** db (`data/users/me`, `save` ersetzt den ganzen Datensatz), assets, sample (KI),
  downloads, user, mcp (Google Drive, Parallel Search). Beim Neuveröffentlichen `capabilities` weglassen (bleibt erhalten).
- **Simulation:** `sim/mock7.js` + `sim/run184.js` (Vorlage). Ablauf: App in eine Testseite mit Mock packen,
  echten Datenstand aus der App-Datenbank (ArtifactData list/query) als Seed laden, Playwright mit 390×780,
  Testschritte zwischen ` // Unternehmer vorher` und ` console.log('ERR'` einsetzen, Konsolenfehler ausgeben.
  Pfade im Skript an das neue Scratchpad anpassen. Echte Daten nie ins Repository legen.
  Syntaxprüfung: größtes `<script>` herausziehen → `node --check`.
- **Assets-Mock einfrieren** (`Object.freeze`) – auf claude.ai ist der Namespace eingefroren; ein Proxy darauf
  hatte vom 25.11. bis zur Korrektur alle Uploads kaputt gemacht. `assetsScan` ist deshalb ein einfaches Objekt.

## Firmen
Nur HeimDrive GmbH (Taxi) und HDP Drive Plus GmbH (Mietwagen). Es gibt keine weiteren Firmen – nichts dazu fragen oder anlegen.
Firmendaten immer aus dem Firmendatensatz / `fiDefaults` (siehe CLAUDE.md Regel 6).

## Feste fachliche Regeln (vom GF so festgelegt)
- **Anzeige:** Name „Demo KI Flottencockpit“, Hinweis „Fantasiedaten, nur zu Programmierzwecken“
  (Handy: `.demostreifen`, Desktop: `.demohinweis`). Funktionale Texte (Drive-Ordner „Flottencockpit Versand/Ablage“,
  `FK_SCHL`, „Flottencockpit Abruf-Anfrage“) NICHT umbenennen.
- **Strom:** Fahrer sind nie an Stromkosten beteiligt (`stromPct: 0`).
- **Tank:** nur echte Tankbelege werden gutgeschrieben. Elektroautos: keine Tankkosten (Ladekarte).
  Fahrer mit Elektro + Verbrenner im Monat: Tankbelege höchstens bis Sprit-Soll = km × Verbrauch × Spritpreis (`spritSoll`).
  Minus/Kosten nur in der Unternehmerkasse, nicht in der Fahrerkasse.
- **Apcoa:** Fahrerkasse = Einfahrten × 1,50 € (`APCOA_FAHRER`); Unternehmerkasse = Einfahrten × Bruttopreis je Auto.
  Fahrer je Einfahrt = laufende Schicht; sonst nächster Check-in innerhalb 4 h oder Schicht ≤ 20 min vorher beendet; sonst niemand (nicht raten).
  Nur Elektro- und Inklusionsautos haben Transponder. Feste Zuordnungen `TP_FEST`: M791→B-MP 5570E, M793→B-MP 5530E,
  M790→B-MP 5532E, M789→B-AT 363, M715→B-MP 5502E, M792→B-MP 5513E; `TP_FEST_AB`: M571 ab 12/2026 → B-SU 3336,
  M801 ab 12/2026 → B-SO 3336, M803 ab 12/2026 → B-SU 3336. Feste Zuordnungen gehen vor Gelerntem.
  **Der Nutzer pflegt die Transponder selbst:** Fahrzeuge → ganz unten „📡 Apcoa-Transponder“ (Datensatz `set_transponder`,
  beim ersten Öffnen aus `TP_FEST_DEF`/`TP_FEST_AB_DEF` angelegt). Neue Zuordnungen dort eintragen lassen, nicht im Code.
- **Aus der Flotte** (`AUS_FLOTTE`): B-MP 5547E und B-SU 3600 ab 12/2026 (Status „Nicht mehr in Flotte“, ab 01.12. aus der Fahrzeugauswahl; November unverändert).
  `TP_INKLUSION`: B-SU 3600/3632 bis 11/2026, ab 12/2026 B-SU 3336 und B-SO 3336. B-SU 4200 hat keine Ladeberechtigung.
  Erkennung des Apcoa-PDF am Inhalt, nicht am Dateinamen.
- **P-Gebühr erst ab 12/2026** (`P_AB_REGEL`): B-SO 3336, B-SU 3336, B-SU 4200, B-SU 4205, B-BV 2727 – in Unternehmerkasse und Gewinn.
- **Fahrzeugauswahl zeitabhängig** (`set_fahrzeuge.verlauf`): An-/Abwählen gilt ab jetzt, Vergangenheit bleibt.
  Nicht angewählte Autos in der Unternehmerkasse ausblenden.
- **Fahrzeug-Icons:** Vorlage des GF = IONIQ 5 (1:1 aus seinem Bild ausgeschnitten, `FZ_REF_IONIQ`). Alle anderen Modelle zeichnet die KI
  (`modelTier:"complex"`, Vorlage-Bild wird mitgeschickt) genau in diesem Stil, einmal je Modell (`fzs_<marke>-<modell>`, `stil:2`, bereinigt mit
  `svgSauber`, nur als <img>). Herstellerzeichen unten links. „🎨 Skizze neu zeichnen“ im geöffneten Fahrzeug.
- **FREENOW-Tabelle:** Auszahlung steht in „Freenow Buchungen“ (früher „Freenow Guthaben“); `fnGuthaben` liest beide, sonst
  Gesamteinnahmen − außerhalb der App. App-Anteil = Guthaben + Kommission − Trinkgeld.
- **Uber:** Tabelle „automatik“: Zahlung = Fahrpreis − Bargeld + Rückerstattungen + Anpassungen Vorperiode (Endbetrag stimmt mit Uber).
  Nachträgliche Trinkgelder stecken dort in „Anpassungen“ → für exakte Trinkgelder den Uber-Monatsbericht (payments_driver-CSV)
  in der Fahrerkasse hochladen (eigene Auswertung, Aktionen zählen zur Zahlung, Firmen-Bankauszahlung wird übersprungen).
- **Regel je Kassenschnitt:** Modell-Auswahl in der Fahrerkasse gilt nur für diesen Monat (`f.regelMonat`), Personalakte bleibt;
  Schlüssel von Hand = festes Modell (z. B. 45 → Altvertrag 45) stellt das Modell ein. „📌 dauerhaft für ihn“ speichert in der Personalakte.
  Unter jeder App-Zeile steht eine Erklärung für den Fahrer (`fkErklaerung`).
- **Bolt HDP Drive Plus (intern API):** `apps-script/bolt_intern_import.gs` schreibt Blatt „Bolt Intern“ in „automatik“
  (Script-Eigenschaft `HDP_INTERN_API_KEY`, Funktion `flottenBoltInternEinrichten`). App liest es zusätzlich zu „Bolt API“, Doppelte
  (gleicher Fahrer, Auto, Minute ±1) zählen einmal. Schnittstelle liefert keine Provision → Satz `set_umsatz.boltMwPct`
  (Fahrerkasse → Bolt-Zeile „🚐 Bolt-Provision Mietwagen“). LOS-Autos (P-MW) gibt es nur bei Bolt: Umsatz = Fahrpreis − Provision
  (netto) in Analyse, Fahrerkasse (Schlüssel auf netto) und UK (dort keine zweite App-Gebühr).
- **Fahrerkasse je Firma:** Fährt jemand im Zeitraum für mehrere Firmen (Firma je Schicht = Firma des Autos), erscheint oben ein
  Umschalter; je Firma eigene Schichten/App-Zahlungen (nach Spalte Firma), eigener Speicherplatz (`fk_…_<firmaId>`, Hauptfirma ohne Zusatz)
  und eigene Regel (Personalakte `fkRegeln[firmaId]`, Hauptfirma `fkRegel`). Lohn, Belege, myPOS, Strafen, Apcoa nur bei der Hauptfirma.
- **Kosten & Gewinn:** zeigt nur Autos, die im Zeitraum ausgewählt waren (`fzZeit.im`) oder Umsatz hatten – nicht mehr alle aus dem Kostenmodell.
  Fahrername steht in der Fahrerkasse im festen Ergebnis-Balken rechts (bei zwei Firmen mit Firmenname).
- **Taxifunk zeitabhängig:** Häkchen unter „Kosten einstellen“ speichert `funkVerlauf [{an, ab}]` – gilt ab dem Monat, frühere Monate
  bleiben (Kosten & Gewinn, Unternehmerkasse, Rest in der Fahrerkasse).
- **Mitarbeiter:** Firmenfeld oben bietet in der Mitarbeiterliste „Alle Firmen“ (Standard); eine gewählte Firma zeigt nur deren Mitarbeiter.
- **Mietwagen HDP (LOS):** Fahrer tanken selbst → keine Tankgutschrift (`SELBST_TANKEN_FIRMA`). Online-Zahlungen: Kassenschnitt-Prognose
  je Firma (wie Fahrerkasse), bei zwei Firmen Summe + Teile. Bolt: Fahrer bekommt nur App-Fahrten + Trinkgeld − Provision gutgeschrieben.
- **Unternehmerkasse je Firma:** Umschalter HeimDrive (Taxi) | HDP (MW). Je Firma nur deren Autos (Firma des Autos, ohne Firma = HeimDrive),
  App-Einnahmen nach Spalte Firma (ohne Firma = HeimDrive), eigener Datensatz (`ukRecId`: HeimDrive `uk_<Monat>`, sonst `uk_<Monat>_<firmaId>`).
  Lohn-Abgleich mit der Fahrerkasse über die Firma des Mitarbeiters.
- **P Mietwagen im Startmonat anteilig:** SV + ½ Versicherung zählen ab der ersten Fahrt bis Monatsende (`betriebsAnteil`, Betriebsbeginn =
  erste Schicht/Fahrt in den Daten, nur wenn nach Datenbeginn). LOS-ZZ 774 ab 23.11. (8/30), LOS-BQ 328 ab 24.11. (7/30), LOS-RY 204 ab 29.11. (2/30).
- **Mietwagen (P Mietwagen, HDP/LOS):** kein TaxiFusion und kein Eichamt – weder in der Unternehmerkasse (TaxiFusion je Pacht-Taxi nur mit
  Taxameter-Schichten) noch in Kosten & Gewinn / Rest (`KOSTEN_OHNE_BEI_MW`, `kostenBeiP`). Posten im Kostenmodell bleiben stehen, zählen nur nicht.
- **Energie-Untergrenze (Gewinn):** Strom bzw. Tank mind. 10–15 % vom Umsatz je nach Preis in den Grundwerten (`energiePct`: Strom 0,50→10 %,
  0,90 €/kWh→15 %; Sprit 1,50→10 %, 2,10 €→15 %). Gilt im Rest der Fahrerkasse (Strom bei Elektro; „Tank geschätzt“, wenn Belege darunter)
  und in Kosten & Gewinn (Sprit). Mietwagen: kein Sprit (Fahrer tanken selbst). Fahrer-Kassenschnitt selbst bleibt unverändert.
- **Rest (Fahrerkasse):** + Eigenbeteiligung des Fahrers (Einnahme der Firma). P-Gebühr bei einem Auto auf mind. den Umsatz des Fahrers
  (inkl. Extra-Umsatz) – TaxiFusion kann unvollständig sein.
- **Lohn:** Lohn in der Unternehmerkasse eintragen ⇄ „überwiesen“ in der Fahrerkasse (beide Richtungen, wird verrechnet).
- **Unbekannte O-Zahlungen 11/2026:** nur als verschleierte Summen je Fahrer (`fkx_*`, art „unbekannt“) gespeichert,
  Gebühren sind in der App änderbar.
- **Dokumente:** Fahrzeugschein (ZB I) und Konzessionsauszug nach dem Upload zuschneiden (KI liefert Ecken, Entzerrung),
  Originalgröße auf weißem A4 (ZB I quer, Auszug hoch), KEIN Kontrast/Scan-Filter, Original behalten
  (`assetIdOrig`, Knopf „Original“ unter dem Dokument). Hintergrundjob: 3 Versuche je Dokument, Timeouts, überspringen statt anhalten.
- **Taxifunk:** Original-TAXI-ONE-Formular (AcroForm, `FUNK_VORLAGE`) mit pdf-lib füllen; feste Texte/Schrift nie ändern.
- **Texte für Fahrer:** keine Wörter „SV/Sozialversicherung“, kein „%“/„Anteil“. Kein TaxiFusion-Logo.
  Kündigungen brauchen eine eigenhändige Unterschrift.
- **Arbeitsvertrag:** Datum unter den Unterschriften („Ort, Datum“) = Arbeitsbeginn (`vertragDatum`), bei beiden Vorlagen;
  nur wenn „Datum der Unterzeichnung“ von Hand anders gesetzt wird (`datumHand`), gilt dieses. „Digital unterschrieben am …“ zeigt den echten Tag.
  In der Vertragsliste steht klein „📝 Intern: erstellt am …“ (`erstelltAm`, bleibt beim Unterschreiben erhalten); nur für uns, nicht im PDF.
- **Kein Google Drive mehr (Anweisung GF, 04.12.2026):** Dateien liegen im App-Speicher (assets). Umzugs-Job beim Öffnen
  (`umzug`, nach dem Zuschnitt) holt jede nur als Drive-Link gespeicherte Datei einmal und setzt `assetId`/`assetIdOrig`, `umzug`; 3 Versuche, dann `umzugFehler`.
  Dateien über 10 MB gibt die Drive-Schnittstelle nicht heraus → `umzugFehler`, Grund „über 10 MB – bleibt in Drive“, kein Abbruch des Umzugs.
  Drive-Ablage, täglicher und 4-h-Drive-Abgleich abgeschaltet, ☁-Drive-Knöpfe entfernt. Rest (Drive-Suche, „Fahrer Modell“, Drive-Texte) folgt nach dem Umzug.
- **HDP (Mietwagen) rechnet vom Nettoumsatz ab** (= Bolt „Deine Einnahmen“, z. B. Nov. 2026 Mohannad 1.991,83).
  Die HDP-Schnittstelle liefert den Fahrpreis OHNE Trinkgeld, Stornogebühren, Ausgleichszahlungen und Bolt-Aktionen fehlen.
  Daher Schätzung: Fahrten + Trinkgeld − Bolt-Gebühr (Standard 30,7 %, `BOLT_MW_PCT_STANDARD`, änderbar in der Fahrerkasse),
  angezeigt als „ca.“ mit Klammer, was fehlt (`HDP_FEHLT`). Trägt man in der Fahrerkasse „Deine Einnahmen“ + „Bargeld erhalten“
  aus der Bolt-App ein (`f.boltAbr`), wird exakt gerechnet: Fahrer steht Netto × Regel − Eigenbeteiligung zu, Ergebnis = Bargeld − das → wer zahlt wem.
  Fahrer-Erklärung bei HDP: `fkErklaerungHdp` (ohne %/Anteil/SV). Die App-Gutschrift-Erklärung heißt `fkAppErklaerung`.
  Unternehmerkasse: bei HDP-Fahrten keine zweite Provision (schon im Netto).
  In der Fahrerkasse heißt das Umsatzfeld bei HDP „Bolt netto (ca.)“ statt „TaxiFusion“.
  Knopf „🚐 Erklärung ›“ unter dem Fahrernamen öffnet das Popup (Wort „Abrechnung“ dort nie verwenden – Anweisung GF).
  FreeNow-Zeile ist bei HDP-Fahrern ausgeblendet (nur sichtbar, falls doch FreeNow-Werte da sind).
- **Regel-Vorlagen:** Liegt der Umsatz unter der niedrigsten Stufe, gilt die niedrigste Stufe (z. B. „MW Schicht 45-250“ unter 4.000 € → 40), nicht mehr pauschal 50.
- **TaxiFusion-Login (seit 12/2026):** POST `api.app.taxifusion.de/login` mit `{username, password}` → JSON `{token}`, danach `Authorization: Bearer`.
  Kein `tf-session`-Cookie mehr (alte Skripte scheitern daran). Fehlersuche: `tfLoginTest()` in taxifusion_import.gs.
- **TaxiFusion sperrt seit 04.12.2026 Google-Server** (alles 404, auch `/enums`). Abruf deshalb über die Chrome-Erweiterung
  `taxifusion-erweiterung/` (im Browser des GF, mit seiner TaxiFusion-Sitzung, Konten über `cpanel/switch-account/<Nr>`), täglich ab 5 Uhr
  → Web-App `apps-script/taxifusion_empfang.gs` (eigenes Apps-Script-Projekt, Schlüssel `TF_UPLOAD_KEY` nur als Script-Eigenschaft) → „TF Schichten“/„TF Status“.
  Keine Umgehung der Sperre über fremde Server.
- **HDP-Portal (hdpdriveplus-intern.de):** HDP will Arbeitsverträge über ihr Portal. Fahrerakte (nur Firma HDP) → Bereich „HDP-Portal“
  → „An HDP übertragen ›“ (kleines Fenster: Anrede, Status, Vertragsart, Eintritt, Befristung, Std., Lohn, Urlaub, Probezeit; Rest aus der Akte).
  App legt Drive-Datei „Flottencockpit HDP-Auftrag“ (JSON mit den HDP-Formularfeldern) an → `apps-script/hdp_uebertragung.gs`
  (eigenes Projekt „HDP Übertragung“, alle 5 Min., Login mit Script-Eigenschaften `HDP_WEB_USER`/`HDP_WEB_PW`, POST an
  `/zentrale/mitarbeiter/neu` mit `action=speichern`, prüft vorher auf Doppelte) → Datei wird zu „Flottencockpit HDP-Ergebnis“ (nur Status)
  → App-Regel liest sie, setzt `emp.hdp` (wartet/angelegt/vorhanden/fehler) und löscht die Datei. Keine Dokumente/PDFs, den Vertrag erstellt HDP.
  **Zusatzangaben:** Auftrag enthält `ergaenzung` (Steuer-ID, SV, Krankenkasse, IBAN, Führerschein, P-Schein) und ggf. `hdpId`; das Skript trägt sie danach
  auf `/zentrale/mitarbeiter/<Nr>/bearbeiten` ein (Zuordnung über Feld-BESCHRIFTUNG, vorhandene Werte werden nicht überschrieben, „None“ → leer). `hdpBearbeitenTest` (nur lesen) zeigt die Felder.
  Offen: Dokument-Upload (`/zentrale/mitarbeiter/<Nr>/dokumente`, Sammel-PDF → „Sonstige Unterlagen“) – braucht die Upload-Anfrage (cURL ohne Cookies) vom GF.
  **Bekannter Portal-Fehler (HDP):** Die Befristung (`befristet`/`befristet_bis`) wird vom Portal nicht übernommen (auch der Browser-Klick auf „Speichern“ springt auf „Unbefristet" zurück;
  JS-Fehler auf der Bearbeiten-Seite, Zeile ~2524 `addEventListener` von null). Das Skript meldet das getrennt („Befristung vom Portal nicht übernommen"). HDP informieren, bis dahin von Hand setzen.
  Außerdem: Behörde (P-Schein) wird auf 80 Zeichen gekürzt – ein langer Text ließ das ganze Speichern still scheitern.
  Dokument-Upload: bewusst zurückgestellt (GF, 10.12.).
  HeimDrive-Portal (http://45.84.199.254:8000, Mitarbeiter → Einstellen, 4 Schritte): noch nicht angebunden, Schritte 2–4 + Speicher-Anfrage fehlen.
- **Dateispeicher (Assets) max. 1 GB / 5000 Dateien.** Seite „Speicher“ (Mehr → Daten): Belegung, Größte, „Gehört zu nichts“
  (keine Akte/kein Datensatz/kein App-Quelltext verweist darauf, älter als 2 Std.), „Doppelt“ (gleiche Größe+Typ → SHA-256 des Inhalts,
  Prüfsummen in localStorage `pv.sp.hash`; Zusammenführen stellt alle Verweise auf die älteste Datei um, löscht dann die Kopien),
  „Nach Fahrer“ (Dokumente ankreuzen → „Für Claude kopieren“ mit `[empId|docId]` oder direkt löschen; Lohnabrechnungen aus dem Lohn-Import
  nicht wählbar, kommen sonst automatisch wieder). Weil sich nach dem Zusammenführen Akten eine Datei teilen können, löscht `caps.assets.delete`
  nur, wenn höchstens ein Datensatz die Datei verwendet (`assetZaehlen`); `deleteHart` nur für die Speicher-Seite.
  Umzug Drive → App hält bei vollem Speicher an (`umzug.voll`, keine Leiste), zählt das nicht als Fehlversuch; alte „quota_or_state“-Fehler werden neu versucht.
  Kategorie „Firma & Formulare“ nach Firma gruppiert (`spFirmen`, Schreibvarianten zusammengeführt, Badge aktuell/alt, alles wählen je Firma);
  jede Kategorie nach Größe/Name sortierbar. Datei antippen → App-Popup (`dateiOeffnen` → `DateiViewer`/`PdfModal`), keine /_blob-Links (im Rahmen gesperrt).
- **Frühere Firmen (`ALT_FIRMA_RE`):** App-Regel entfernt bei jedem Öffnen deren Dokumente aus Akten und Firmenablage und löscht Dateien ohne Verweis.
  Ausnahme: Dokumente, deren Feld `firma` eine heutige Firma ist (z. B. Kaufvertrag von der alten Firma), bleiben.
- Nie Geheimnisse/Kontodaten im Chat, in der App-Quelle oder im Repository; keine echten Personendaten an externe Dienste.

## Unterschrift aus der Ferne (Stand 18.12.2026, App v546)
- **Seite:** Repo `sero36/unterschrift` (öffentlich, nur Code) → `https://sero36.github.io/unterschrift/`. Läuft nur im Browser des Mitarbeiters (pdf.js, pdf-lib), sucht „Unterschrift“ (nicht Arbeitgeber) und setzt das Feld. Das Schreiben kommt aus dem Link (`#d=z<base64url deflate-raw>&n=<Name>`) oder per Dateiauswahl. Rückgabe: unterschriebenes PDF + Unterschrift als PNG (Teilen/Speichern).
- **App:** Kündigung ⋮-Menü: „Zum Unterschreiben schicken (Link)“ (`kueSchicken`, PDF ohne Logo/Stempel = `opts.leicht`, damit der Link ~17.000 Zeichen bleibt), „Unterschriebenes hochladen“ (PNG → Schreiben mit Logo/Stempel neu bauen + `empSig`; PDF → ersetzen), „Empfang hier unterschreiben lassen“ (`DokUnterschrift`, am selben Gerät).
- **Automatische Rückgabe (in Arbeit):** Cloudflare-Worker `signaturserver/worker.js` (Branch `claude/unterschrift-link-*`, KV `AUFTRAEGE`, Secret `MCP_PFAD`), läuft auf `https://unterschriften.mr-benz33.workers.dev`. MCP-Werkzeuge `auftrag_anlegen` / `auftrag_abfragen` / `auftrag_loeschen`; öffentlich nur `GET /auftrag/<id>` und `POST /auftrag/<id>/unterschrift` (CORS nur sero36.github.io). Connector „Unterschriften“ wird in claude.ai mit URL `…/mcp/<MCP_PFAD>` angelegt (Pfad nie in Chat/Repo). **Offen:** neue Sitzung (Connector sichtbar), App: Auftrag anlegen + Status abholen + Unterschrift einbauen (`mcp`-Capability `Unterschriften`), Seite: Auftrag per `?a=<id>` laden und Unterschrift posten statt Dateien zurückzusenden; Aufträge nach Abholung löschen. Arbeitsverträge/Quittungen danach.

## Offene Fragen an den GF
- P-Regel für B-AT 363; Kampagnen-Bonus; Mietwagen-USt; FreeNow-Portal-Link.
- Konzessionsnummern B-BV 2727, B-SU 4200, B-SU 4205; Transponder M501–M503, M800.
- Doppelter Datensatz B-SU 3336; 
- Unbekannte O-Zahlungen auch in der Unternehmerkasse?; „Alle“ in der Fahrzeugauswahl zeitabhängig machen?
- 24 Dokumente ohne Datei neu hochladen.
- Zuschnitt: 8 fehlgeschlagene Dokumente neu versuchen?
- Branch `freenow-abruf-einrichten` nach `main` übernehmen, damit CLAUDE.md/Übergabe automatisch geladen werden?
