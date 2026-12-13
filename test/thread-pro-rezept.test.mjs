// Neues Rezept: eigene Nachricht im Kanal als Thread, unter der Nachricht des Absenders nur ein Verweis
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setupEnv, APP, TANDOOR, installFetch, fakeTandoor, json } from "./helpers.mjs";

const { data } = setupEnv({ REZEPT_VORLAGE: "1", AGENT_DATA: "", SLACK_BOT_TOKEN: "xoxb-test", SLACK_CHANNEL: "C1" });
process.env.AGENT_DATA = join(data, "rezepte");
const step = { name: "Schritt 1", instruction: "Kochen.", time: 5, order: 0, ingredients: [] };
const tandoor = fakeTandoor([{ id: 1, name: "Vorlage", steps: [step], servings: 4, keywords: [] }]);
const posts = [];
let n = 0;
installFetch([
  [TANDOOR, tandoor.handle],
  ["https://slack.com/api/", async (url, init) => {
    const method = new URL(url).pathname.split("/").pop();
    const body = JSON.parse(init.body);
    if (method === "chat.postMessage") posts.push(body);
    return json({ ok: true, ts: `100.${++n}`, permalink: "https://example.slack.com/archives/C1/p1001" });
  }],
]);
const job = join(data, "auftrag.json");
writeFileSync(job, JSON.stringify({ kind: "import", urls: ["https://x.de/r"], images: [], text: "", ts: "7.0", channel: "C1", user: "U1" }));
process.env.REZEPT_JOB = job;
const rez = await import(APP("lib/rezepte.mjs"));

test("Import: Vorschlag als eigene Nachricht (Thread mit Rezeptname), Verweis unter der Nachricht des Absenders", async () => {
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify({ name: "Gulasch", description: "Gulasch.", servings: 4, working_time: 20, waiting_time: 90, keywords: ["Einfach", "Herzhaft", "Hauptgericht"], devices: ["Topf"], steps: [{ instruction: "Schmoren.", time: 90, ingredients: [{ amount: 500, unit: "g", food: "Zwiebel" }] }], image_prompt: "Gulasch", changes: ["Aus Link übernommen"] }));
  const r = await rez.propose();
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const [proposal, backlink] = posts;
  assert.equal(proposal.thread_ts, undefined, "Vorschlag ist eine eigene Nachricht im Kanal");
  assert.match(JSON.stringify(proposal.blocks), /Gulasch/);
  assert.equal(backlink.thread_ts, "7.0", "Verweis unter der Nachricht des Absenders");
  assert.match(JSON.stringify(backlink.blocks), /Gulasch.*zum Vorschlag/);
  const p = Object.values(rez.loadStore().proposals)[0];
  assert.equal(p.slack.thread_ts, "100.1");
  assert.deepEqual(p.slack.old_ts, ["7.0"]);
  assert.equal(rez.proposalByThread("100.1").id, p.id, "Antwort im neuen Thread");
  assert.equal(rez.proposalByThread("7.0").id, p.id, "Antwort unter der alten Nachricht gehört weiter dazu");
});

test("Überarbeiten bleibt im Thread des Vorschlags und behält old_ts", async () => {
  const p = Object.values(rez.loadStore().proposals)[0];
  writeFileSync(job, JSON.stringify({ kind: "revise", proposal: p.id, text: "mehr Zwiebeln", ts: "8.0", thread_ts: "100.1", channel: "C1", user: "U1" }));
  writeFileSync(rez.DRAFT_FILE(), JSON.stringify({ name: "Gulasch", description: "Gulasch.", servings: 4, working_time: 20, waiting_time: 90, keywords: ["Einfach", "Herzhaft", "Hauptgericht"], devices: ["Topf"], steps: [{ instruction: "Schmoren.", time: 90, ingredients: [{ amount: 700, unit: "g", food: "Zwiebel" }] }], image_prompt: "Gulasch", changes: ["Mehr Zwiebeln"] }));
  posts.length = 0;
  const r = await rez.propose();
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(posts[0].thread_ts, "100.1");
  assert.equal(posts.length, 1, "kein zweiter Verweis");
  assert.deepEqual(rez.loadStore().proposals[p.id].slack.old_ts, ["7.0"]);
});
