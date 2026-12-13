// Ergänzung im Thread zu einem schon übernommenen Rezept (z. B. Foto der Nährwerte) → neuer Verbesserungsvorschlag
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setupEnv, APP, TANDOOR, installFetch, fakeTandoor } from "./helpers.mjs";

const { data } = setupEnv({ REZEPT_VORLAGE: "1", AGENT_DATA: "" });
process.env.AGENT_DATA = join(data, "rezepte");
const step = { name: "Schritt 1", instruction: "Wirsing kochen.", time: 5, order: 0, ingredients: [] };
const tandoor = fakeTandoor([{ id: 1, name: "Vorlage", steps: [step], servings: 4, keywords: [] }, { id: 7, name: "Rahmwirsing", steps: [step], servings: 4, keywords: [] }]);
installFetch([[TANDOOR, tandoor.handle]]);
const job = join(data, "auftrag.json");
writeFileSync(job, JSON.stringify({ kind: "improve", recipe: 7, text: "Hier die Nährwerte", images: [], ts: "5.0", thread_ts: "1.0", channel: "C1", user: "U1" }));
process.env.REZEPT_JOB = job;
const rez = await import(APP("lib/rezepte.mjs"));

const entwurf = {
  original_id: 999, // wird vom Auftrag überschrieben
  name: "Rahmwirsing",
  description: "Cremiger Rahmwirsing.",
  servings: 4,
  working_time: 20,
  waiting_time: 0,
  keywords: ["Einfach", "Herzhaft", "Hauptgericht"],
  devices: ["Topf"],
  steps: [{ instruction: "Wirsing kochen.", time: 5, ingredients: [{ amount: 450, unit: "g", food: "Wirsing" }] }],
  nutrition: { calories: 320, proteins: 8, fats: 24, carbohydrates: 16 },
  image_prompt: "Wirsing in Sahne",
  changes: ["Nährwerte vom Foto der Packung übernommen"],
};

test("Ergänzung: Verbesserungsvorschlag für das übernommene Rezept, nicht für die Nummer aus der Datei", async () => {
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify(entwurf));
  const r = await rez.propose();
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const p = Object.values(rez.loadStore().proposals)[0];
  assert.equal(p.kind, "quality");
  assert.equal(p.original_id, 7);
  assert.equal(p.single, true, "zählt nicht zur Tagesmenge der Qualitätsprüfung");
  assert.equal(p.status, "open");
});

test("Antwort im Thread findet den offenen Vorschlag statt des erledigten", () => {
  const store = rez.loadStore();
  const slack = { channel: "C1", thread_ts: "1.0", last_ts: "1.1" };
  store.proposals.alt = { id: "alt", kind: "import", status: "applied", recipe_id: 7, created: "2026-01-01T00:00:00Z", slack };
  Object.values(store.proposals).find((p) => p.id !== "alt").slack = { channel: "C1", thread_ts: "1.0", last_ts: "6.0" };
  rez.saveStore(store);
  assert.equal(rez.proposalByThread("1.0").status, "open");
  const s2 = rez.loadStore();
  Object.values(s2.proposals).forEach((p) => p.id !== "alt" && (p.status = "applied"));
  rez.saveStore(s2);
  assert.notEqual(rez.proposalByThread("1.0").id, undefined, "ohne offenen der neueste");
});
