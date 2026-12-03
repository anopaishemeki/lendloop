// Plumbing shared by the hook scripts: read the event from stdin, run a
// command in the project, and answer Claude Code in the JSON it expects.
// Reference: https://code.claude.com/docs/en/hooks
import { execFileSync } from "node:child_process";
import path from "node:path";
import { text } from "node:stream/consumers";

export const PROJECT_DIR =
  process.env.CLAUDE_PROJECT_DIR ?? path.resolve(import.meta.dirname, "../..");

/** The event Claude Code sends on stdin. */
export async function readEvent() {
  const raw = await text(process.stdin);
  return raw.trim() ? JSON.parse(raw) : {};
}

/** A single JSON object on stdout is how a hook that exits 0 gives a decision. */
export function answer(output) {
  process.stdout.write(JSON.stringify(output));
}

/** PreToolUse: refuse the tool call and tell Claude why. */
export function deny(reason) {
  answer({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  });
}

/** Adds text to Claude's context without blocking anything. */
export function addContext(hookEventName, additionalContext) {
  answer({ hookSpecificOutput: { additionalContext, hookEventName } });
}

/** Runs a command in the project. Never throws: returns whether it passed and its output. */
export function run(command, args) {
  try {
    const stdout = execFileSync(command, args, {
      cwd: PROJECT_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, output: stdout };
  } catch (error) {
    return { ok: false, output: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}

export const currentBranch = () =>
  run("git", ["rev-parse", "--abbrev-ref", "HEAD"]).output.trim();

/**
 * `git status --porcelain`, untouched: each line starts with two status
 * columns, so trimming the output would shift the first path. `-uall` lists
 * the files inside a new directory, not just the directory.
 */
export const gitStatus = () =>
  run("git", ["status", "--porcelain", "-uall"]).output;

/** A path relative to the project root, or null when it lies outside it. */
export function inProject(filePath) {
  if (!filePath) return null;
  const relative = path.relative(PROJECT_DIR, path.resolve(filePath));
  return relative.startsWith("..") || path.isAbsolute(relative)
    ? null
    : relative.split(path.sep).join("/");
}

/** The end of a long tool output: enough for Claude to act on. */
export function tail(output, limit = 3000) {
  return output.length > limit ? `…${output.slice(-limit)}` : output;
}
