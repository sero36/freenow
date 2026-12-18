# Unterschriften-Briefkasten

Kleiner Cloudflare-Worker. Das Cockpit legt einen Auftrag an (Schreiben als PDF), der Mitarbeiter
unterschreibt über die Seite `sero36.github.io/unterschrift`, die Unterschrift holt das Cockpit ab.
Aufträge verfallen nach 30 Tagen. Im Code stehen keine Zugangsdaten.

## Einrichten (nur im Cloudflare-Dashboard, nichts im Terminal)
1. Cloudflare → **Storage & Databases → KV → Create** → Name `AUFTRAEGE`.
2. **Workers & Pages → Create → Hello World** → Name `unterschriften` → Deploy → **Edit code** → den ganzen Inhalt von `worker.js` einfügen → Deploy.
3. Worker → **Settings → Bindings → Add → KV namespace** → Variable `AUFTRAEGE`, Namespace `AUFTRAEGE`.
4. Worker → **Settings → Variables and Secrets → Add** → Typ **Secret**, Name `MCP_PFAD`, Wert: eine lange Zufallsfolge (mind. 30 Zeichen, nur Buchstaben und Ziffern). Nicht weitergeben.
5. Connector-Adresse in claude.ai (Einstellungen → Connectoren → Benutzerdefinierten Connector hinzufügen, ohne Anmeldung):
   `https://unterschriften.<dein-subdomain>.workers.dev/mcp/<MCP_PFAD>`
