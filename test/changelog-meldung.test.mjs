// Update-Meldung in Slack: Änderungsprotokoll aus dem CHANGELOG
import { test } from "node:test";
import assert from "node:assert/strict";
import { APP } from "./helpers.mjs";

const { entriesSince, changelogText, shorten, mrkdwn } = await import(APP("lib/changelog.mjs"));

const text = `# Changelog

## Unveröffentlicht

### Neu
- **Alkohol erkennen:** Enthält ein Rezept Alkohol, setzt das Werkzeug das Schlagwort. Dazu gibt es einen Knopf.
- **Zweites:** Noch etwas, siehe [README](https://x.de/r).

### Behoben
- Ein Fehler wurde behoben.
  Zweite Zeile davon.

## 2026-12-13 18-03 · [PR #23](https://x) · Image-Tag \`a\`

### Neu
- **Mittlere Version:** Etwas aus der Mitte.

## 2026-12-13 17-34 · [PR #22](https://x) · Image-Tag \`b\`

### Geändert
- **Alte Version:** Das war schon gemeldet.
`;

test("Nur neuere Versionen als die zuletzt gemeldete, plus Unveröffentlicht", () => {
  const e = entriesSince(text, "2026-12-13 17-34");
  assert.deepEqual(e.map((x) => x.kind), ["Neu", "Neu", "Behoben", "Neu"]);
  assert.ok(!e.some((x) => /Alte Version/.test(x.text)));
  assert.match(e[2].text, /Ein Fehler wurde behoben\. Zweite Zeile davon\./, "Fortsetzungszeile");
});

test("Ohne bekannte Vorversion nur Unveröffentlicht", () => {
  assert.equal(entriesSince(text, "").length, 3);
  assert.equal(entriesSince(text, "dev").length, 3);
  assert.equal(entriesSince("", "2026-01-01 00-00").length, 0);
});

test("Kurzfassung: Titel und erster Satz, Slack-Format", () => {
  assert.equal(shorten("**Alkohol erkennen:** Enthält ein Rezept Alkohol, setzt das Werkzeug das Schlagwort. Dazu gibt es einen Knopf."), "*Alkohol erkennen:* Enthält ein Rezept Alkohol, setzt das Werkzeug das Schlagwort.");
  assert.equal(mrkdwn("siehe [README](https://x.de/r)"), "siehe <https://x.de/r|README>");
  assert.ok(shorten("**T:** " + "wort ".repeat(100)).length <= 240);
});

test("Meldung: Symbole je Art, Obergrenze und Link zum ganzen Changelog", () => {
  const out = changelogText(entriesSince(text, "2026-12-13 17-34"), 2);
  const lines = out.split("\n");
  assert.match(lines[0], /^✨ \*Alkohol erkennen:\*/);
  assert.match(lines[1], /^✨ /);
  assert.equal(lines[2], "… und 2 weitere");
  assert.match(lines[3], /Ganzes Changelog/);
  assert.equal(changelogText([]), "");
});
