// SessionStart: gives Claude the state of the working tree before it reads
// anything, and says so when a rule is about to be broken.
import { existsSync } from "node:fs";
import path from "node:path";
import { answer, git, PROJECT_DIR, readEvent } from "./lib.mjs";
import { changedFiles } from "./rules.mjs";

await readEvent();
const branch = git("rev-parse", "--abbrev-ref", "HEAD") || "unknown";
const dirty = changedFiles(git("status", "--porcelain")).length;

const notes = [
  `Branch: ${branch}. Uncommitted files: ${dirty}.`,
  "Hooks in .claude/hooks enforce CLAUDE.md here: npm and npx only, a branch per change, no attribution lines, and no edits to .env files or generated code. Edited files are formatted, and lint and typecheck run when you finish.",
];
if (branch === "main") {
  notes.push(
    "You are on main: create a branch (feat/…, fix/…, docs/…) before changing anything."
  );
}
if (!existsSync(path.join(PROJECT_DIR, "node_modules"))) {
  notes.push("node_modules is missing: run `npm ci` first.");
}

answer({
  hookSpecificOutput: {
    additionalContext: notes.join("\n"),
    hookEventName: "SessionStart",
  },
});
