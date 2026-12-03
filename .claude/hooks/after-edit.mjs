// PostToolUse (Edit, Write): keeps what Claude just wrote in the repo's shape.
// - A changed n8n snippet is copied into the workflow exports that use it.
// - A changed workflow export is scanned for secrets and instance IDs.
// - Source files are formatted and lint-fixed by Biome.
// Exit 2 sends stderr back to Claude, which then fixes what is left.
import { existsSync } from "node:fs";
import path from "node:path";
import {
  answer,
  inProject,
  PROJECT_DIR,
  readEvent,
  run,
  tail,
} from "./lib.mjs";
import { isFormattable } from "./rules.mjs";

const BIOME = path.join(PROJECT_DIR, "node_modules/.bin/biome");

const event = await readEvent();
const file = inProject(event.tool_input?.file_path);
if (!file) process.exit(0);

const notes = [];
const problems = [];

if (file.startsWith("n8n/snippets/")) {
  const sync = run("node", ["scripts/sync-n8n-snippets.mjs"]);
  if (sync.ok)
    notes.push(`Synced into the workflow exports: ${sync.output.trim()}`);
  else problems.push(`npm run sync:n8n failed:\n${tail(sync.output)}`);
}
if (file.startsWith("n8n/snippets/") || file.startsWith("n8n/workflows/")) {
  const check = run("node", ["scripts/check-n8n-exports.mjs"]);
  if (!check.ok)
    problems.push(`npm run check:n8n failed:\n${tail(check.output)}`);
}
// Without node_modules there is nothing to format with; `npm ci` comes first.
if (isFormattable(file) && existsSync(BIOME)) {
  const biome = run(BIOME, ["check", "--write", file]);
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
if (notes.length > 0) {
  answer({
    hookSpecificOutput: {
      additionalContext: notes.join("\n"),
      hookEventName: "PostToolUse",
    },
  });
}
