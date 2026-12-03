// PostToolUse (Edit, Write): keeps what Claude just wrote in the repo's shape.
// - A changed n8n snippet is copied into the workflow exports that use it.
// - A changed snippet or workflow export is scanned for secrets and IDs.
// - The file is formatted and lint-fixed by Biome. biome.json decides which
//   files that covers; the flags make Biome skip the rest without an error.
// The tool call has already happened, so nothing is blocked: exit 2 sends
// stderr back to Claude, which then fixes what is left.
import { existsSync } from "node:fs";
import path from "node:path";
import {
  addContext,
  inProject,
  PROJECT_DIR,
  readEvent,
  run,
  tail,
} from "./lib.mjs";

const BIOME = path.join(PROJECT_DIR, "node_modules/.bin/biome");

const event = await readEvent();
const file = inProject(event.tool_input?.file_path);
if (!file) process.exit(0);

const notes = [];
const problems = [];
const isSnippet = file.startsWith("n8n/snippets/");

if (isSnippet) {
  const sync = run("node", ["scripts/sync-n8n-snippets.mjs"]);
  if (sync.ok) {
    notes.push(`Synced into the workflow exports: ${sync.output.trim()}`);
  } else {
    problems.push(`npm run sync:n8n failed:\n${tail(sync.output)}`);
  }
}
if (isSnippet || file.startsWith("n8n/workflows/")) {
  const check = run("node", ["scripts/check-n8n-exports.mjs"]);
  if (!check.ok) {
    problems.push(`npm run check:n8n failed:\n${tail(check.output)}`);
  }
}
// Without node_modules there is nothing to format with; `npm ci` comes first.
if (existsSync(BIOME)) {
  const biome = run(BIOME, [
    "check",
    "--write",
    "--no-errors-on-unmatched",
    "--files-ignore-unknown=true",
    file,
  ]);
  if (!biome.ok) {
    problems.push(
      `Biome still reports problems in ${file}:\n${tail(biome.output)}`
    );
  }
}

if (problems.length > 0) {
  process.stderr.write(problems.join("\n\n"));
  process.exit(2);
}
if (notes.length > 0) addContext("PostToolUse", notes.join("\n"));
