/* One-time localStorage migration from the old German keys and values (mv-sprache, mv-auswahl, …) to the
   English ones. Loaded first on every page, before i18n.js reads "mv-language". Each old key is copied
   (with its value translated where needed) unless the new key already exists, then the old key is deleted.
   Safe to run on every load: once the old keys are gone it does nothing. */
(() => {
  const MODE = { antwort: "direct", denken: "reasoning", rechner: "tools", werkzeuge: "with_tools", muster: "with_solution", bild: "with_image" };
  const RANKING_MODE = { direkt: "direct", denken: "reasoning", werkzeuge: "with_tools", muster: "with_solution", bild: "with_image" };
  const DB_FIELD = { datenbank: "database", nutzer: "user", rolle: "role", sammlung: "collection", abfrage: "query", passwort: "password" };
  const json = (convert) => (v) => JSON.stringify(convert(JSON.parse(v)));
  const renameKeys = (o, map) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [map[k] || k, v]));
  const MIGRATIONS = {
    "mv-sprache": ["mv-language"],
    "mv-auswahl": ["mv-models"],
    "mv-ds": ["mv-dataset"],
    "mv-ds-auswahl": ["mv-datasets"],
    "mv-fmodi": ["mv-question-modes", json((list) => list.map((m) => MODE[m] || m))],
    "mv-grenzen": ["mv-limits", json((o) => renameKeys(o, { antwort: "direct", denken: "reasoning" }))],
    "mv-ansicht": ["mv-run-panels", json((o) => renameKeys(o, { innen: "modelView" }))],
    "mv-innen-ansicht": ["mv-model-view", (v) => ({ schichten: "layers", entscheidungen: "decisions" })[v] || v],
    "mv-rang-modus": ["mv-ranking-mode", (v) => RANKING_MODE[v] || v],
    "mv-rang-sicht": ["mv-ranking-view", (v) => ({ gesamt: "overall", laeufe: "runs" })[v] || v],
    "mv-pruefer": ["mv-grader", (v) => ({ an: "on", aus: "off" })[v] || v],
    "mv-chatmodell": ["mv-chat-model"],
    "mv-system": ["mv-system-prompt"],
    "mv-db": ["mv-db", json((o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) =>
      k === "art" ? ["kind", v] : [k, v && typeof v === "object" ? renameKeys(v, DB_FIELD) : v])))],
  };
  let storage;
  try { storage = window.localStorage; storage.getItem("mv-language"); } catch { return; }   // storage blocked (private mode, sandbox)
  for (const [oldKey, [newKey, convert = (v) => v]] of Object.entries(MIGRATIONS)) {
    try {
      const value = storage.getItem(oldKey);
      if (value == null) continue;
      if (oldKey === newKey) {   // same key, old value layout ("art" instead of "kind"): convert in place once
        if ("art" in (JSON.parse(value) || {})) storage.setItem(newKey, convert(value));
        continue;
      }
      if (storage.getItem(newKey) == null) storage.setItem(newKey, convert(value));
      storage.removeItem(oldKey);
    } catch {
      try { if (oldKey !== newKey) storage.removeItem(oldKey); } catch {}   // unreadable old value: drop it
    }
  }
})();
