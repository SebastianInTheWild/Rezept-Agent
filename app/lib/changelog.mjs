// Kurzes Änderungsprotokoll für die Update-Meldung in Slack: liest das CHANGELOG.md, das mit im Image liegt.
// Zum Bauzeitpunkt steht die neue Version noch unter „Unveröffentlicht“ (GitHub Actions benennt sie erst nach dem Bau),
// ältere Versionen haben eine Überschrift „## 2026-11-03 10-11 · …“. Gezeigt wird alles, was neuer ist als die zuvor
// gemeldete Version. Autor: SebastianInTheWild · MIT-Lizenz

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HEADING = "## Unveröffentlicht";
export const CHANGELOG_URL = "https://github.com/SebastianInTheWild/Rezept-Agent/blob/main/CHANGELOG.md";
const FILES = () => [process.env.CHANGELOG_FILE, "/CHANGELOG.md", fileURLToPath(new URL("../../CHANGELOG.md", import.meta.url))].filter(Boolean);

export function readChangelog() {
  const f = FILES().find((p) => existsSync(p));
  return f ? readFileSync(f, "utf8") : "";
}

/**
 * Einträge (Stichpunkte) der Versionen nach `prevRelease` („2026-11-03 10-11“, leer/„dev“ = nur „Unveröffentlicht“),
 * neueste zuerst: [{ kind: "Neu" | "Geändert" | "Behoben" | …, text }]
 */
export function entriesSince(text, prevRelease = "") {
  const lines = String(text || "").split("\n");
  const prev = /^\d{4}-\d{2}-\d{2} \d{2}-\d{2}$/.test(prevRelease) ? prevRelease : "";
  const out = [];
  let take = false;
  let kind = "";
  let current = null;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      const v = line.slice(3).match(/^(\d{4}-\d{2}-\d{2} \d{2}-\d{2})\b/)?.[1];
      take = line === HEADING || Boolean(v && prev && v > prev);
      kind = "";
      current = null;
      continue;
    }
    if (!take) continue;
    if (line.startsWith("### ")) kind = line.slice(4).trim();
    else if (/^- /.test(line)) out.push((current = { kind, text: line.slice(2).trim() }));
    else if (current && /^\s+\S/.test(line)) current.text += ` ${line.trim()}`; // Fortsetzungszeile
    else if (!line.trim()) current = null;
  }
  return out;
}

/** Markdown → Slack-mrkdwn (fett, Links) */
export const mrkdwn = (s) => s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "<$2|$1>").replace(/\*\*([^*]+)\*\*/g, "*$1*");

/** „**Titel:** Erster Satz …“ – der Titel und der erste Satz, höchstens `max` Zeichen */
export function shorten(text, max = 230) {
  const t = mrkdwn(text);
  const head = t.match(/^\*[^*]+\*:?/)?.[0] || "";
  const rest = t.slice(head.length).trim();
  const sentence = rest.match(/^.*?[.!?](?=\s|$)/)?.[0] || rest;
  let out = `${head} ${sentence}`.trim();
  if (out.length > max) out = `${out.slice(0, max).replace(/\s+\S*$/, "")} …`;
  return out;
}

const ICON = { "Neu": "✨", "Geändert": "🔧", "Behoben": "🐛" };

/** Slack-Text mit höchstens `limit` Stichpunkten; leer, wenn es nichts zu zeigen gibt */
export function changelogText(entries, limit = 8) {
  if (!entries.length) return "";
  const shown = entries.slice(0, limit).map((e) => `${ICON[e.kind] || "•"} ${shorten(e.text)}`);
  const more = entries.length - shown.length;
  return [...shown, more > 0 ? `… und ${more} weitere` : "", `<${CHANGELOG_URL}|Ganzes Changelog>`].filter(Boolean).join("\n");
}
