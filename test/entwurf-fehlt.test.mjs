// Entwurf in Tandoor gelöscht, Vorschlag steht noch „offen“: klare Meldung, „neu schicken“ schließt ihn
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

async function neuerVorschlag(name) {
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify({ name, description: "x.", servings: 4, working_time: 10, waiting_time: 0, keywords: ["Einfach", "Herzhaft", "Hauptgericht"], devices: ["Topf"], steps: [{ instruction: "Kochen.", time: 5, ingredients: [{ amount: 100, unit: "g", food: "Zwiebel" }] }], image_prompt: "x", changes: ["Aus Text"] }));
  const r = await rez.propose();
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  return Object.values(rez.loadStore().proposals).find((p) => p.name === name);
}
const entwurfLoeschen = (p) => tandoor.recipes.delete(p.draft_id);

test("Entwurf gelöscht: Übernehmen sagt klar, was zu tun ist; Verwerfen geht", async () => {
  const p = await neuerVorschlag("Zwiebelsuppe");
  assert.equal(await rez.draftMissing(p.id), false);
  entwurfLoeschen(p);
  assert.equal(await rez.draftMissing(p.id), true);
  await assert.rejects(rez.applyProposal(p.id, "U1"), /Entwurf wurde in Tandoor gelöscht.*Verwerfen/);
  const r = await rez.rejectProposal(p.id, "U1");
  assert.equal(r.ok, true);
  assert.equal(rez.loadStore().proposals[p.id].status, "rejected");
});

test("„Neu schicken“ schließt Vorschläge ohne Entwurf, andere bleiben offen", async () => {
  const weg = await neuerVorschlag("Thunfischtoast");
  entwurfLoeschen(weg);
  const r = await rez.resendProposal(weg.id);
  assert.deepEqual({ ok: r.ok, closed: r.closed, name: r.name }, { ok: true, closed: true, name: "Thunfischtoast" });
  const s = rez.loadStore().proposals[weg.id];
  assert.equal(s.status, "rejected");
  assert.equal(s.gone, true);
  assert.equal(s.decided_by, "system");
  assert.ok(!rez.openProposals().some((x) => x.id === weg.id));
});
