// Alkohol im Rezept: Schlagwort „Alkohol“ vom Werkzeug, Knopf „Alkoholfrei zubereiten“
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setupEnv, APP, TANDOOR, installFetch, fakeTandoor } from "./helpers.mjs";

const { data } = setupEnv({ REZEPT_VORLAGE: "1", AGENT_DATA: "" });
process.env.AGENT_DATA = join(data, "rezepte");
const step = { name: "Schritt 1", instruction: "Kochen.", time: 5, order: 0, ingredients: [] };
const tandoor = fakeTandoor([{ id: 1, name: "Vorlage", steps: [step], servings: 4, keywords: [] }]);
installFetch([[TANDOOR, tandoor.handle]]);
const job = join(data, "auftrag.json");
writeFileSync(job, JSON.stringify({ kind: "import", urls: [], images: [], text: "Rezept", ts: "1.0", channel: "C1", user: "U1" }));
process.env.REZEPT_JOB = job;
const rez = await import(APP("lib/rezepte.mjs"));

const mit = (...foods) => ({ steps: [{ ingredients: foods.map((f) => (typeof f === "string" ? { food: f } : f)) }] });

test("Erkennung: Alkohol ja, falsche Treffer nein", () => {
  assert.deepEqual(rez.alcoholIn(mit("Rotwein", "Zwiebel", "Rum", "Weißbier", "Amaretto", "Glühwein")), ["Rotwein", "Rum", "Weißbier", "Amaretto", "Glühwein"]);
  assert.deepEqual(rez.alcoholIn(mit("Weinessig", "Weintraube", "Rumpsteak", "Ingwer", "Portobello", "Amarettini", "Pfefferkorn", "Malzbier", "Weißweinessig")), []);
  assert.deepEqual(rez.alcoholIn(mit({ food: "Weißwein", note: "alkoholfrei" }, "Rum-Aroma", "alkoholfreies Bier")), []);
  assert.deepEqual(rez.alcoholIn(mit("Gin", "Sekt", "Weinbrand", "Rotwein")), ["Gin", "Sekt", "Weinbrand", "Rotwein"]);
  assert.deepEqual(rez.alcoholIn(mit("Rotwein", "rotwein")), ["Rotwein"], "keine Doppelten");
  assert.deepEqual(rez.alcoholIn({}), []);
});

const entwurf = (foods) => ({
  name: "Gulasch",
  description: "Gulasch.",
  servings: 4,
  working_time: 20,
  waiting_time: 90,
  keywords: ["Einfach", "Herzhaft", "Hauptgericht", "Alkohol"],
  devices: ["Topf"],
  steps: [{ instruction: "Schmoren.", time: 90, ingredients: foods }],
  image_prompt: "Gulasch",
  changes: ["Aus Text übernommen"],
});

test("Import mit Rotwein: Schlagwort Alkohol, Knopf und Hinweis im Vorschlag", async () => {
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify(entwurf([{ amount: 200, unit: "ml", food: "Rotwein" }, { amount: 2, unit: "Stück", food: "Zwiebel" }])));
  const r = await rez.propose();
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const p = Object.values(rez.loadStore().proposals)[0];
  assert.deepEqual(p.alcohol, ["Rotwein"]);
  const draft = [...tandoor.recipes.values()].find((x) => x.name.includes("Gulasch"));
  assert.ok(draft.keywords.some((k) => k.name === "Alkohol"));
  const msg = rez.proposalMessage(p, { name: "Gulasch", changes: ["x"] }, { kind: "import", warnings: [] });
  const buttons = msg.blocks.find((b) => b.type === "actions").elements.map((e) => e.action_id);
  assert.ok(buttons.includes("rz_alcohol_free"));
  assert.match(JSON.stringify(msg.blocks), /Enthält Alkohol.*Rotwein/);
});

test("Alkoholfreie Fassung: Schlagwort und Knopf verschwinden, Originalzutat bleibt als Notiz", async () => {
  const p = Object.values(rez.loadStore().proposals)[0];
  writeFileSync(job, JSON.stringify({ kind: "revise", proposal: p.id, text: "alkoholfrei", ts: "2.0", thread_ts: "1.0", channel: "C1", user: "U1" }));
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify(entwurf([{ amount: 200, unit: "ml", food: "Traubensaft", note: "statt 200 ml Rotwein" }, { amount: 2, unit: "Stück", food: "Zwiebel" }])));
  const r = await rez.propose();
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const after = rez.loadStore().proposals[p.id];
  assert.deepEqual(after.alcohol, []);
  const draft = [...tandoor.recipes.values()].find((x) => x.name.includes("Gulasch"));
  assert.ok(!draft.keywords.some((k) => k.name === "Alkohol"), "Schlagwort weg, obwohl der Agent es mitgeschickt hat");
  const msg = rez.proposalMessage(after, { name: "Gulasch", changes: ["x"] }, { kind: "revise", warnings: [] });
  assert.ok(!msg.blocks.find((b) => b.type === "actions").elements.some((e) => e.action_id === "rz_alcohol_free"));
});
