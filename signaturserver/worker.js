// Unterschriften-Briefkasten (Cloudflare Worker + KV). Enthält keine Zugangsdaten.
// Geheimer Pfad für das Cockpit: Secret MCP_PFAD (Cloudflare → Worker → Einstellungen → Variablen und Geheimnisse).
const SEITE = "https://sero36.github.io";            // nur diese Seite darf Aufträge laden/unterschreiben
const TTL = 60 * 60 * 24 * 30;                        // Aufträge verfallen nach 30 Tagen
const cors = (extra) => ({ "access-control-allow-origin": SEITE, "vary": "origin", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", ...extra });
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", ...h } });
const zufall = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, "0")).join(""); };
const ID = /^[0-9a-f]{32}$/;

const TOOLS = [
  { name: "auftrag_anlegen", description: "Legt einen Unterschriftsauftrag an. Gibt die Auftrags-ID zurück.",
    inputSchema: { type: "object", properties: { pdf_base64: { type: "string", description: "Schreiben als PDF (Base64)" }, name: { type: "string", description: "Dateiname" },
      art: { type: "string", description: "optional: \"ansicht\" = nur zum Ansehen (kein Unterschreiben), Inhalt ist vom Cockpit verschlüsselt" }, ttl_stunden: { type: "number", description: "optional, nur bei art=ansicht: Lebensdauer in Stunden (1–72, Standard 24)" } }, required: ["pdf_base64", "name"] } },
  { name: "auftrag_abfragen", description: "Fragt Status und ggf. die Unterschrift (PNG als Data-URL) eines Auftrags ab.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "auftrag_loeschen", description: "Löscht einen Auftrag endgültig.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
];

async function werkzeug(env, name, a) {
  if (name === "auftrag_anlegen") {
    if (typeof a.pdf_base64 !== "string" || a.pdf_base64.length > 3_000_000) throw new Error("PDF fehlt oder zu groß");
    const id = zufall(); const ansicht = a.art === "ansicht";
    const ttl = ansicht ? Math.round(Math.min(72, Math.max(1, Number(a.ttl_stunden) || 24)) * 3600) : TTL;   // Ansichtslinks laufen nach 24 Std. ab (max. 72)
    await env.AUFTRAEGE.put(id, JSON.stringify({ pdf: a.pdf_base64, name: String(a.name || "Schreiben.pdf").slice(0, 120), status: ansicht ? "ansicht" : "offen", art: ansicht ? "ansicht" : "unterschrift", erstellt: Date.now() }), { expirationTtl: ttl });
    return { id, laeuft_ab: ansicht ? Date.now() + ttl * 1000 : undefined };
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
  if (req.method === "GET" && t.length === 2) return json({ name: j.name, pdf: j.pdf, status: j.status, art: j.art || "unterschrift" }, 200, cors({ "cache-control": "no-store" }));
  if (req.method === "POST" && t[2] === "unterschrift") {
    if (j.status !== "offen") return json({ error: j.art === "ansicht" ? "nur zum Ansehen" : "bereits unterschrieben" }, 409, cors());
    const b = await req.json().catch(() => null);
    if (!b || typeof b.unterschrift !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.unterschrift) || b.unterschrift.length > 400_000) return json({ error: "ungültig" }, 400, cors());
    j.status = "unterschrieben"; j.unterschrift = b.unterschrift; j.am = Date.now(); delete j.pdf;
    await env.AUFTRAEGE.put(t[1], JSON.stringify(j), { expirationTtl: TTL });
    return json({ ok: true }, 200, cors());
  }
  return json({ error: "nicht gefunden" }, 404, cors());
}


// Ansichtsseite für verschlüsselte Dokumente (z. B. Lohnabrechnung): /lohn/<id>#<Schlüssel>. Der Schlüssel steht nach dem „#“ und gelangt nie zum Server.
const ANSICHT = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Dokument</title>
<style>body{margin:0;font:16px system-ui,sans-serif;background:#eef0f6;color:#1d2433}header{position:sticky;top:0;background:#fff;padding:12px 14px;border-bottom:1px solid #dde;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
h1{font-size:15px;margin:0;flex:1 1 100%}button,a.b{font:inherit;font-weight:600;font-size:14px;padding:9px 14px;border-radius:12px;border:1px solid #c9cde0;background:#fff;color:#1d2433;text-decoration:none}
button.p{background:linear-gradient(135deg,#4b63f0,#9a5bf0);color:#fff;border:0}#m{padding:18px 14px;text-align:center}#s canvas{display:block;width:100%;max-width:900px;margin:8px auto;background:#fff;box-shadow:0 2px 10px rgba(30,40,90,.15)}small{color:#667}</style></head>
<body><header><h1 id="t">Dokument wird geladen …</h1><button class="p" id="sv" hidden>Speichern / Teilen</button><a class="b" id="dl" hidden>Herunterladen</a><small id="ex" hidden>Dieser Link läuft automatisch ab.</small></header><div id="m"></div><div id="s"></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script><script>
(async()=>{ const M=document.getElementById("m"), fehl=(x)=>{ M.textContent=x; document.getElementById("t").textContent="Dokument nicht verfügbar"; };
 try{ const id=location.pathname.split("/").filter(Boolean)[1]||"", k=location.hash.slice(1); if(!/^[0-9a-f]{32}$/.test(id)||!k) return fehl("Der Link ist unvollständig. Bitte den ganzen Link öffnen.");
  const r=await fetch("/auftrag/"+id,{cache:"no-store"}); if(r.status===404) return fehl("Dieser Link ist abgelaufen oder wurde gelöscht."); if(!r.ok) return fehl("Das Dokument konnte nicht geladen werden.");
  const j=await r.json(); if(j.art!=="ansicht") return fehl("Dieser Link ist kein Ansichtslink.");
  const b=(x)=>Uint8Array.from(atob(x.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0)); const raw=b(j.pdf); const key=await crypto.subtle.importKey("raw",b(k),"AES-GCM",false,["decrypt"]);
  let klar; try{ klar=await crypto.subtle.decrypt({name:"AES-GCM",iv:raw.slice(0,12)},key,raw.slice(12)); }catch(e){ return fehl("Der Schlüssel im Link passt nicht. Bitte den ganzen Link verwenden."); }
  const blob=new Blob([klar],{type:"application/pdf"}), url=URL.createObjectURL(blob), name=(j.name||"Dokument").replace(/[^A-Za-z0-9ÄÖÜäöüß _.-]/g,"")+".pdf";
  document.getElementById("t").textContent=(j.name||"Dokument"); const dl=document.getElementById("dl"); dl.href=url; dl.download=name; dl.hidden=false; document.getElementById("ex").hidden=false;
  const sv=document.getElementById("sv"); const f=new File([blob],name,{type:"application/pdf"}); if(navigator.canShare&&navigator.canShare({files:[f]})){ sv.hidden=false; sv.onclick=()=>navigator.share({files:[f],title:name}).catch(()=>{}); }
  M.textContent=""; pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf=await pdfjsLib.getDocument({data:new Uint8Array(klar)}).promise; for(let i=1;i<=pdf.numPages;i++){ const pg=await pdf.getPage(i), v0=pg.getViewport({scale:1}), w=Math.min(innerWidth,900), v=pg.getViewport({scale:(w/v0.width)*(devicePixelRatio||1)}); const c=document.createElement("canvas"); c.width=v.width; c.height=v.height; document.getElementById("s").appendChild(c); await pg.render({canvasContext:c.getContext("2d"),viewport:v}).promise; }
 }catch(e){ fehl("Das Dokument konnte nicht angezeigt werden."); } })();
</script></body></html>`;
const ansichtSeite = () => new Response(ANSICHT, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff" } });

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
    if (env.MCP_PFAD && u.pathname === "/mcp/" + env.MCP_PFAD) return mcp(req, env);
    if (u.pathname.startsWith("/auftrag/")) return oeffentlich(req, env, u.pathname);
    if (req.method === "GET" && /^\/lohn\/[0-9a-f]{32}$/.test(u.pathname)) return ansichtSeite();
    return new Response("Not found", { status: 404 });
  },
};
