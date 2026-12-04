// TaxiFusion → Flottencockpit
// Läuft im eigenen Chrome, mit deiner normalen TaxiFusion-Anmeldung. Es wird kein Passwort gespeichert.
// Ablauf: TaxiFusion-Tab (im Hintergrund) öffnen → in der Seite die Schichten aller Konten holen → an die Google-Web-App schicken.

const KONTEN = []; // nur das angemeldete Konto (aktuell 42905); weitere Kundennummern hier eintragen, z. B. ["42902"]
const STUNDE_AB = 5;          // frühestens ab 5 Uhr
const PRUEF_MIN = 60;         // jede Stunde prüfen, ob heute schon erfolgreich abgerufen wurde

chrome.runtime.onInstalled.addListener(() => planen());
chrome.runtime.onStartup.addListener(() => { planen(); faelligPruefen(); });
chrome.alarms.onAlarm.addListener(a => { if (a.name === "tf-pruefen") faelligPruefen(); });
chrome.runtime.onMessage.addListener((m, _s, antwort) => {
  if (m && m.art === "jetzt") { abrufen("von Hand").then(antwort); return true; }
});

function planen() { chrome.alarms.create("tf-pruefen", { delayInMinutes: 1, periodInMinutes: PRUEF_MIN }); }

const heute = () => new Date().toLocaleDateString("de-DE");
async function faelligPruefen() {
  const { letzterErfolg } = await chrome.storage.local.get("letzterErfolg");
  if (new Date().getHours() < STUNDE_AB) return;
  if (letzterErfolg && new Date(letzterErfolg).toLocaleDateString("de-DE") === heute()) return;
  await abrufen("automatisch");
}

const fmt = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

let laeuft = false;
async function abrufen(wie) {
  if (laeuft) return { ok: false, text: "Abruf läuft schon" };
  laeuft = true;
  const { webappUrl, schluessel } = await chrome.storage.local.get(["webappUrl", "schluessel"]);
  let tabId = null, eigenerTab = false;
  try {
    if (!webappUrl || !schluessel) throw new Error("Bitte erst Web-App-Adresse und Schlüssel eintragen (Klick auf das Symbol).");
    const j = new Date();
    const von = fmt(new Date(j.getFullYear(), j.getMonth() - 1, 1)), bis = fmt(j);

    // vorhandenen TaxiFusion-Tab nehmen, sonst einen im Hintergrund öffnen
    const tabs = await chrome.tabs.query({ url: "https://app.taxifusion.de/*" });
    if (tabs.length) tabId = tabs[0].id;
    else { const t = await chrome.tabs.create({ url: "https://app.taxifusion.de/dashboard", active: false }); tabId = t.id; eigenerTab = true; await geladen(tabId); }

    const [erg] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: tfSeitenAbruf, args: [von, bis, KONTEN] });
    const daten = erg && erg.result;
    if (!daten || !daten.ok) throw new Error((daten && daten.fehler) || "Keine Antwort aus der TaxiFusion-Seite");

    const r = await fetch(webappUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ quelle: "taxifusion", token: schluessel, von, bis, konten: daten.konten }) });
    const txt = await r.text(); let a = {}; try { a = JSON.parse(txt); } catch (e) { throw new Error("Web-App antwortet nicht wie erwartet (HTTP " + r.status + ")"); }
    if (!a.ok) throw new Error("Web-App: " + (a.fehler || "Fehler"));

    const text = daten.konten.map(k => k.fehler ? k.kunde + ": ✕ " + k.fehler : k.kunde + ": " + k.shifts.length + " Schichten").join(" · ");
    const fehlerKonten = daten.konten.filter(k => k.fehler);
    if (fehlerKonten.length === daten.konten.length) throw new Error(text);
    await chrome.storage.local.set({ letzterErfolg: Date.now(), letzterStatus: (fehlerKonten.length ? "⚠ " : "✓ ") + new Date().toLocaleString("de-DE") + " (" + wie + ") – " + text });
    chrome.action.setBadgeText({ text: fehlerKonten.length ? "!" : "" }); if (fehlerKonten.length) chrome.action.setBadgeBackgroundColor({ color: "#9A5B00" });
    return { ok: !fehlerKonten.length, text };
  } catch (e) {
    const text = String((e && e.message) || e);
    await chrome.storage.local.set({ letzterStatus: "✕ " + new Date().toLocaleString("de-DE") + " (" + wie + ") – " + text });
    chrome.action.setBadgeText({ text: "!" }); chrome.action.setBadgeBackgroundColor({ color: "#B3261E" });
    if (wie === "automatisch") chrome.notifications.create({ type: "basic", iconUrl: "icon128.png", title: "TaxiFusion-Abruf fehlgeschlagen", message: text });
    return { ok: false, text };
  } finally {
    if (eigenerTab && tabId != null) { try { await chrome.tabs.remove(tabId); } catch (e) { } }
    laeuft = false;
  }
}

function geladen(tabId) {
  return new Promise((ok) => {
    const fertig = () => { chrome.tabs.onUpdated.removeListener(l); setTimeout(ok, 2500); };
    const l = (id, info) => { if (id === tabId && info.status === "complete") fertig(); };
    chrome.tabs.onUpdated.addListener(l);
    setTimeout(fertig, 30000);
  });
}

// Läuft IN der TaxiFusion-Seite (gleiche Anmeldung wie im Browser). Holt alle Konten (Hauptkonto + verknüpfte Konten).
async function tfSeitenAbruf(von, bis, bekannte) {
  const API = "https://api.app.taxifusion.de";
  const t = localStorage.getItem("authToken");
  const kopf = { "Content-Type": "application/json", "Accept": "application/json, text/plain, */*" };
  if (t && t !== "token" && t !== "demo-token") kopf.Authorization = "Bearer " + t;
  const anfrage = async (pfad, opt) => {
    const r = await fetch(API + pfad, Object.assign({ headers: kopf, credentials: "include" }, opt || {}));
    if (r.status === 401 || r.status === 403) throw new Error("Nicht bei TaxiFusion angemeldet – bitte app.taxifusion.de öffnen und anmelden.");
    if (!r.ok) throw new Error(pfad + ": HTTP " + r.status);
    const tx = await r.text(); return tx ? JSON.parse(tx) : null;
  };
  let start = null, aktuell = null;
  try {
    let p = await anfrage("/cpanel/profile/simple");
    if (!p || p.customerNumber == null) p = await anfrage("/cpanel/profile");
    if (!p || p.customerNumber == null) throw new Error("Kundennummer nicht gefunden – bitte bei TaxiFusion anmelden.");
    start = aktuell = String(p.customerNumber);
    let subs = p.subAccounts;
    if (!Array.isArray(subs)) { try { const v = await anfrage("/cpanel/profile"); subs = (v && v.subAccounts) || []; } catch (e) { subs = []; } }
    const nummern = [start];
    subs.map(s => String(s.customerNumber)).concat((bekannte || []).map(String)).forEach(n => { if (n && nummern.indexOf(n) < 0) nummern.push(n); });
    const konten = [];
    for (const nr of nummern) {
      try {
        if (nr !== aktuell) {
          await anfrage("/cpanel/switch-account/" + nr);
          const q = await anfrage("/cpanel/profile/simple");           // prüfen, ob der Wechsel wirklich geklappt hat
          aktuell = q && q.customerNumber != null ? String(q.customerNumber) : nr;
          if (aktuell !== nr) throw new Error("Wechsel nicht möglich – einmal mit " + nr + " bei TaxiFusion anmelden");
        }
        const shifts = await anfrage("/cpanel/shifts", { method: "POST", body: JSON.stringify({ rangeStartAt: von, rangeEndAt: bis, driverNumber: null, licenseNumber: null, concession: null }) });
        if (!Array.isArray(shifts)) throw new Error("Antwort ist keine Liste");
        konten.push({ kunde: nr, shifts });
      } catch (e) {
        if (/Nicht bei TaxiFusion angemeldet/.test(String(e && e.message)) && nr === start) throw e;
        konten.push({ kunde: nr, fehler: String((e && e.message) || e).replace(/^\/cpanel\/switch-account\/\d+: /, "Wechsel: ").slice(0, 120) });
      }
    }
    return { ok: true, konten };
  } catch (e) {
    return { ok: false, fehler: String((e && e.message) || e) };
  } finally {
    if (start && aktuell && aktuell !== start) { try { await anfrage("/cpanel/switch-account/" + start); } catch (e) { } }
  }
}
