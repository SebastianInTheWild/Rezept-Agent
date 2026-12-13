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

test("Packungsprodukt: Schlüssel aus Strichcode oder Hersteller + Name", () => {
  assert.equal(rez.productKey({ ean: "4 006 040 123 456", name: "x" }), "ean:4006040123456");
  assert.equal(rez.productKey({ brand: "Hersteller", name: "Mousse au Chocolat" }), "name:hersteller mousse au chocolat");
  assert.equal(rez.productKey({ name: "Ei" }), null, "zu kurz");
  assert.equal(rez.productKey(null), null);
});

test("Dasselbe Packungsprodukt: zweites Foto bietet die Verbesserung des vorhandenen Rezepts an", async () => {
  const mousse = { name: "Mousse au Chocolat", description: "Mousse.", servings: 4, working_time: 10, waiting_time: 120, keywords: ["Einfach", "Süß", "Dessert"], devices: ["Handmixer"], steps: [{ instruction: "Pulver anrühren.", time: 0, ingredients: [{ amount: 105, unit: "g", food: "Mousse-Pulver" }] }], image_prompt: "Mousse", changes: ["Aus Packungsfoto"], product: { brand: "Hersteller", name: "Mousse au Chocolat" } };
  const jobFile = process.env.REZEPT_JOB;
  writeFileSync(jobFile, JSON.stringify({ kind: "import", urls: [], images: [], text: "", ts: "9.0", channel: "C1", user: "U1" }));
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify(mousse));
  const first = await rez.propose();
  assert.equal(first.ok, true, JSON.stringify(first.errors));
  const p1 = Object.values(rez.loadStore().proposals).find((p) => p.name === "Mousse au Chocolat");
  assert.equal(p1.product.key, "name:hersteller mousse au chocolat");
  assert.ok(!p1.duplicates?.some((d) => d.product), "beim ersten Mal nichts bekannt");
  // Übernehmen merkt das Produkt (hier direkt im Speicher, ohne Tandoor-Umbenennung)
  const store = rez.loadStore();
  const real = [...tandoor.recipes.values()].find((r) => r.name.includes("Mousse au Chocolat"));
  real.name = "Mousse au Chocolat"; // wie nach dem Übernehmen: kein Entwurf mehr
  store.products = { [p1.product.key]: real.id };
  store.proposals[p1.id].status = "applied";
  rez.saveStore(store);
  writeFileSync(jobFile, JSON.stringify({ kind: "import", urls: [], images: [], text: "", ts: "10.0", channel: "C1", user: "U1" }));
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify(mousse));
  const second = await rez.propose();
  assert.equal(second.ok, true, JSON.stringify(second.errors));
  const p2 = Object.values(rez.loadStore().proposals).find((p) => p.id !== p1.id && p.name === "Mousse au Chocolat");
  assert.equal(p2.duplicates[0].product, true);
  assert.equal(p2.duplicates[0].id, real.id);
});

test("/naehrwerte-offen: nur Rezepte mit geschätzten Nährwerten, Thread findet das Rezept", async () => {
  tandoor.recipes.set(30, { id: 30, name: "Gulasch", steps: [], servings: 4, keywords: [{ name: "Nährwerte geschätzt" }] });
  tandoor.recipes.set(31, { id: 31, name: "Linsensuppe", steps: [], servings: 4, keywords: [{ name: "Einfach" }] });
  tandoor.recipes.set(32, { id: 32, name: "Eintopf", steps: [], servings: 4, keywords: [{ name: "Nutrition estimated" }, { name: "vorschlag-offen" }] });
  const r = await rez.recipesWithEstimatedNutrition();
  assert.deepEqual(r.list.map((x) => x.name), ["Gulasch"], "ohne Rezepte mit echten Werten und ohne offenen Vorschlag");
  assert.equal((await rez.recipesWithEstimatedNutrition("gula")).list.length, 1);
  const store = rez.loadStore();
  store.nutrition_posts = { 30: { channel: "C1", ts: "50.0", posted: new Date().toISOString() } };
  rez.saveStore(store);
  assert.equal(rez.recipeByNutritionThread("50.0"), 30);
  assert.equal(rez.recipeByNutritionThread("51.0"), null);
  const again = await rez.recipesWithEstimatedNutrition();
  assert.equal(again.list.length, 0, "heute schon gezeigt");
  assert.equal(again.shown_recently, 1);
});
