// Stop: Claude does not finish on a working tree that fails lint or typecheck.
// A failure blocks the stop and hands Claude the errors to fix.
//
// Typecheck is the reason this runs at Stop: it needs the whole project.
// Lint is quick, and repeats here because files changed through a shell
// command never pass through the after-edit hook.
//
// Each state of the working tree is checked once:
// - `stop_hook_active` is true when Claude is already continuing because of a
//   stop hook, so that second stop is always allowed.
// - A fingerprint of the changed files is saved after every run, pass or fail.
//   An unchanged tree is not checked again, so a failure Claude cannot fix
//   (your own work in progress) costs one run, not one per turn.
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  answer,
  gitStatus,
  PROJECT_DIR,
  readEvent,
  run,
  tail,
} from "./lib.mjs";
import { changedFiles, isCodeFile } from "./rules.mjs";

const event = await readEvent();
if (event.stop_hook_active) process.exit(0);

const changed = changedFiles(gitStatus()).filter(isCodeFile);
if (changed.length === 0) process.exit(0);

function stamp(file) {
  try {
    const { mtimeMs, size } = statSync(path.join(PROJECT_DIR, file));
    return `${file}:${mtimeMs}:${size}`;
  } catch {
    return `${file}:deleted`;
  }
}
const fingerprint = createHash("sha256")
  .update(changed.map(stamp).join("\n"))
  .digest("hex");
const cache = path.join(
  event.scratchpad_dir ?? tmpdir(),
  `lendloop-stop-${event.session_id ?? "session"}`
);
try {
  if (readFileSync(cache, "utf8") === fingerprint) process.exit(0);
} catch {
  // Nothing checked yet in this session.
}
writeFileSync(cache, fingerprint);

const failures = [];
const lint = run("npm", ["run", "--silent", "lint"]);
if (!lint.ok) failures.push(`npm run lint:\n${tail(lint.output)}`);
const types = run("npm", ["run", "--silent", "typecheck"]);
if (!types.ok) failures.push(`npm run typecheck:\n${tail(types.output)}`);

if (failures.length > 0) {
  answer({
    decision: "block",
    reason: `The working tree does not pass the checks. Fix what your changes caused, then finish:\n\n${failures.join("\n\n")}`,
  });
}
