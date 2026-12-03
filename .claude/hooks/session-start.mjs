// SessionStart: speaks up only when the session starts in a state that breaks
// a rule. Claude Code already puts the branch and git status in context, so
// repeating them here would only spend tokens on every start, resume and
// compaction.
import { existsSync } from "node:fs";
import path from "node:path";
import { addContext, currentBranch, PROJECT_DIR } from "./lib.mjs";

const notes = [];
if (currentBranch() === "main") {
  notes.push(
    "You are on main. This repo takes each change on its own branch: create one (feat/…, fix/…, docs/…) before changing anything."
  );
}
if (!existsSync(path.join(PROJECT_DIR, "node_modules"))) {
  notes.push(
    "node_modules is missing, so the formatter and the checks cannot run: run `npm ci` first."
  );
}
if (notes.length > 0) addContext("SessionStart", notes.join("\n"));
