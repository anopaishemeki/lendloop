// Stop: Claude may not finish while its changes fail lint or typecheck.
// A failure blocks the stop and hands Claude the errors to fix.
// Two guards keep this from looping or wasting time:
// - `stop_hook_active` is true when Claude is already continuing because of a
//   stop hook, so the second stop is always allowed.
// - A fingerprint of the working tree is saved after a pass, so an unchanged
//   tree is not checked twice.
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { answer, git, PROJECT_DIR, readEvent, run, tail } from "./lib.mjs";
import { changedFiles, isFormattable } from "./rules.mjs";

const event = await readEvent();
if (event.stop_hook_active) process.exit(0);

const changed = changedFiles(git("status", "--porcelain")).filter(
  isFormattable
);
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
  // No earlier pass recorded.
}

const failures = [];
const lint = run("npm", ["run", "--silent", "lint"]);
if (!lint.ok) failures.push(`npm run lint:\n${tail(lint.output)}`);
const types = run("npm", ["run", "--silent", "typecheck"]);
if (!types.ok) failures.push(`npm run typecheck:\n${tail(types.output)}`);

if (failures.length > 0) {
  answer({
    decision: "block",
    reason: `Your changes do not pass the checks yet. Fix these, then finish:\n\n${failures.join("\n\n")}`,
  });
} else {
  writeFileSync(cache, fingerprint);
}
