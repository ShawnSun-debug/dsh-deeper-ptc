// SHA-5: reproduce the preset Deep PTC derives, offline, from the official declaration.
// Prints the persona (prefix/suffix) digests and writes the derived preset for archival.
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseOfficialPreset } from "../../lib/preset/upstream.mjs";
import { deriveDeepPtc } from "../../lib/preset/model.mjs";

const official = new URL("./upstream-ptc.patch.yml", import.meta.url);
const text = readFileSync(official, "utf8");
const upstream = parseOfficialPreset(text);
const { preset, report } = deriveDeepPtc(upstream, { environment: "powershell", foregroundSeconds: 30 });
const row = preset.plugins.find(r => r.id === "persona" || r.name === "@deepseek-ai/dsh-persona");
const prefix = row.config.prefix, suffix = row.config.suffix;
const digest = s => createHash("sha256").update(s, "utf8").digest("hex");
writeFileSync(new URL("./derived-preset.json", import.meta.url), JSON.stringify(preset, null, 2), "utf8");
writeFileSync(new URL("./persona-baseline.json", import.meta.url), JSON.stringify({ prefix, suffix, sha256: { prefix: digest(prefix), suffix: digest(suffix), joined: digest(prefix + "\n" + suffix) } }, null, 2), "utf8");
console.log(JSON.stringify({ upstreamRows: report.upstreamRows, persona: report.persona, environment: report.environment, prefixChars: prefix.length, suffixChars: suffix.length, sha256: { prefix: digest(prefix), suffix: digest(suffix), joined: digest(prefix + "\n" + suffix) }, presetRows: preset.plugins.length }, null, 1));