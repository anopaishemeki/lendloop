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

/** Runs a command in the project. Never throws: returns its exit code and output. */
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

export const git = (...args) => run("git", args).output.trim();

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
