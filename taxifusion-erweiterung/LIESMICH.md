# TaxiFusion → Flottencockpit (Chrome-Erweiterung)

Holt jeden Morgen (ab 5 Uhr, sobald Chrome läuft) die TaxiFusion-Schichten von Vormonat + laufendem Monat
aus der **eigenen, angemeldeten** TaxiFusion-Sitzung – für das Hauptkonto und alle verknüpften Konten –
und schickt sie an die Google-Web-App `apps-script/taxifusion_empfang.gs`, die sie in „Umsatzdaten App“ schreibt.
Kein Passwort wird gespeichert. Grund: Seit 04.12.2026 antwortet TaxiFusion Google-Servern nicht mehr (404).

Installation: chrome://extensions → Entwicklermodus an → „Entpackte Erweiterung laden“ → diesen Ordner wählen.
Dann Symbol anklicken → Einstellungen: Web-App-Adresse (…/exec) und Schlüssel (aus `tfEmpfangEinrichten`) eintragen.
