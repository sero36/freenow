const $ = id => document.getElementById(id);
async function zeigen() {
  const s = await chrome.storage.local.get(["webappUrl", "schluessel", "letzterStatus"]);
  $("url").value = s.webappUrl || ""; $("key").value = s.schluessel || "";
  $("st").textContent = s.letzterStatus || "Noch kein Abruf.";
  if (!s.webappUrl || !s.schluessel) $("einst").open = true;
}
$("speichern").onclick = async () => {
  await chrome.storage.local.set({ webappUrl: $("url").value.trim(), schluessel: $("key").value.trim() });
  $("st").textContent = "Gespeichert."; $("einst").open = false;
};
$("jetzt").onclick = async () => {
  $("jetzt").disabled = true; $("st").textContent = "Abruf läuft …";
  const a = await chrome.runtime.sendMessage({ art: "jetzt" });
  const s = await chrome.storage.local.get("letzterStatus");
  $("st").textContent = s.letzterStatus || ((a && a.ok ? "✓ " : "✕ ") + ((a && a.text) || ""));
  $("jetzt").disabled = false;
};
zeigen();
