// Unterschriften-Briefkasten (Cloudflare Worker + KV). Enthält keine Zugangsdaten.
// Geheimer Pfad für das Cockpit: Secret MCP_PFAD (Cloudflare → Worker → Einstellungen → Variablen und Geheimnisse).
const SEITE = "https://sero36.github.io";            // nur diese Seite darf Aufträge laden/unterschreiben
const TTL = 60 * 60 * 24 * 30;                        // Aufträge verfallen nach 30 Tagen
const cors = (extra) => ({ "access-control-allow-origin": SEITE, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", ...extra });
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", ...h } });
const zufall = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, "0")).join(""); };
const ID = /^[0-9a-f]{32}$/;

const TOOLS = [
  { name: "auftrag_anlegen", description: "Legt einen Unterschriftsauftrag an. Gibt die Auftrags-ID zurück.",
    inputSchema: { type: "object", properties: { pdf_base64: { type: "string", description: "Schreiben als PDF (Base64)" }, name: { type: "string", description: "Dateiname" } }, required: ["pdf_base64", "name"] } },
  { name: "auftrag_abfragen", description: "Fragt Status und ggf. die Unterschrift (PNG als Data-URL) eines Auftrags ab.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "auftrag_loeschen", description: "Löscht einen Auftrag endgültig.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
];

async function werkzeug(env, name, a) {
  if (name === "auftrag_anlegen") {
    if (typeof a.pdf_base64 !== "string" || a.pdf_base64.length > 3_000_000) throw new Error("PDF fehlt oder zu groß");
    const id = zufall();
    await env.AUFTRAEGE.put(id, JSON.stringify({ pdf: a.pdf_base64, name: String(a.name || "Schreiben.pdf").slice(0, 120), status: "offen", erstellt: Date.now() }), { expirationTtl: TTL });
    return { id };
  }
  if (!ID.test(String(a.id || ""))) throw new Error("ungültige ID");
  const roh = await env.AUFTRAEGE.get(a.id);
  if (name === "auftrag_loeschen") { await env.AUFTRAEGE.delete(a.id); return { geloescht: true }; }
  if (name === "auftrag_abfragen") {
    if (!roh) return { status: "unbekannt" };
    const j = JSON.parse(roh);
    return j.status === "unterschrieben" ? { status: "unterschrieben", unterschrift: j.unterschrift, am: j.am } : { status: j.status };
  }
  throw new Error("unbekanntes Werkzeug");
}

async function mcp(req, env) {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const m = await req.json().catch(() => null); if (!m) return json({ error: "bad json" }, 400);
  if (m.id === undefined) return new Response(null, { status: 202 });           // Benachrichtigung
  const ok = (result) => json({ jsonrpc: "2.0", id: m.id, result });
  const fehler = (code, message) => json({ jsonrpc: "2.0", id: m.id, error: { code, message } });
  if (m.method === "initialize") return ok({ protocolVersion: (m.params && m.params.protocolVersion) || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "unterschriften", version: "1.0.0" } });
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list") return ok({ tools: TOOLS });
  if (m.method === "tools/call") {
    try { const r = await werkzeug(env, m.params.name, m.params.arguments || {}); return ok({ content: [{ type: "text", text: JSON.stringify(r) }] }); }
    catch (e) { return ok({ isError: true, content: [{ type: "text", text: String(e.message || e) }] }); }
  }
  return fehler(-32601, "Methode unbekannt");
}

async function oeffentlich(req, env, pfad) {            // für die Unterschriftsseite des Mitarbeiters
  const t = pfad.split("/").filter(Boolean);            // ["auftrag", id] oder ["auftrag", id, "unterschrift"]
  if (t[0] !== "auftrag" || !ID.test(t[1] || "")) return json({ error: "nicht gefunden" }, 404, cors());
  const roh = await env.AUFTRAEGE.get(t[1]); if (!roh) return json({ error: "nicht gefunden oder abgelaufen" }, 404, cors());
  const j = JSON.parse(roh);
  if (req.method === "GET" && t.length === 2) return json({ name: j.name, pdf: j.pdf, status: j.status }, 200, cors());
  if (req.method === "POST" && t[2] === "unterschrift") {
    if (j.status !== "offen") return json({ error: "bereits unterschrieben" }, 409, cors());
    const b = await req.json().catch(() => null);
    if (!b || typeof b.unterschrift !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.unterschrift) || b.unterschrift.length > 400_000) return json({ error: "ungültig" }, 400, cors());
    j.status = "unterschrieben"; j.unterschrift = b.unterschrift; j.am = Date.now(); delete j.pdf;
    await env.AUFTRAEGE.put(t[1], JSON.stringify(j), { expirationTtl: TTL });
    return json({ ok: true }, 200, cors());
  }
  return json({ error: "nicht gefunden" }, 404, cors());
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
    if (env.MCP_PFAD && u.pathname === "/mcp/" + env.MCP_PFAD) return mcp(req, env);
    if (u.pathname.startsWith("/auftrag/")) return oeffentlich(req, env, u.pathname);
    return new Response("Not found", { status: 404 });
  },
};
