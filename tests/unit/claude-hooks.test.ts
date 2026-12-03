import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  bashVerdict,
  changedFiles,
  fileVerdict,
  isFormattable,
} from "../../.claude/hooks/rules.mjs";
import { findSecret } from "../../scripts/secret-patterns.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const HOOKS = path.join(ROOT, ".claude/hooks");

// Assembled at run time so no secret scanner mistakes a fixture for a leak.
const fake = (prefix: string, length: number) => prefix + "a1B2".repeat(length);

describe("bashVerdict", () => {
  test.each([
    "bun install",
    "bunx convex dev",
    "npm test && bun run build",
    "cd app; bunx shadcn add button",
  ])("refuses Bun: %s", (command) => {
    expect(bashVerdict(command, "feat/x")).toContain("npm and npx only");
  });

  test.each([
    "npm run bundle",
    "echo bun",
    "npx ultracite check",
    "git commit -m 'remove bun lockfile'",
  ])("allows: %s", (command) => {
    expect(bashVerdict(command, "feat/x")).toBeNull();
  });

  test("refuses attribution lines in a commit or pull request", () => {
    const commit = 'git commit -m "fix\n\nCo-Authored-By: Claude <x@y.z>"';
    expect(bashVerdict(commit, "feat/x")).toContain("no attribution lines");
    const pr = 'gh pr create --body "Generated with [Claude Code](x)"';
    expect(bashVerdict(pr, "feat/x")).toContain("no attribution lines");
  });

  test("refuses a commit on main, but not one that branches first", () => {
    expect(bashVerdict("git commit -m x", "main")).toContain("own branch");
    expect(bashVerdict("git commit -m x", "feat/x")).toBeNull();
    expect(
      bashVerdict("git checkout -b fix/y && git commit -m x", "main")
    ).toBeNull();
    expect(bashVerdict("git commit-tree abc", "main")).toBeNull();
  });

  test("refuses pushing to main from anywhere", () => {
    expect(bashVerdict("git push origin main", "feat/x")).toContain(
      "pull request"
    );
    expect(bashVerdict("git push origin HEAD:main", "feat/x")).toContain(
      "pull request"
    );
    expect(bashVerdict("git push", "main")).toContain("pull request");
    expect(
      bashVerdict("git push -u origin feat/main-nav", "feat/x")
    ).toBeNull();
    expect(bashVerdict("git pull", "main")).toBeNull();
  });
});

describe("fileVerdict", () => {
  test.each([
    ".env",
    ".env.local",
    "n8n/.env",
    "convex/_generated/api.d.ts",
    "package-lock.json",
  ])("protects %s", (file) => {
    expect(fileVerdict(file)).not.toBeNull();
  });

  test.each([
    ".env.example",
    "convex/.env.example",
    "n8n/.env.example",
    "src/app/page.tsx",
    "convex/loans.ts",
    "package.json",
  ])("allows %s", (file) => {
    expect(fileVerdict(file)).toBeNull();
  });
});

describe("isFormattable and changedFiles", () => {
  test("covers what Biome handles and skips what it ignores", () => {
    expect(isFormattable("src/app/page.tsx")).toBe(true);
    expect(isFormattable(".claude/hooks/rules.mjs")).toBe(true);
    expect(isFormattable("README.md")).toBe(false);
    expect(isFormattable("n8n/workflows/lendloop-error-handler.json")).toBe(
      false
    );
    expect(isFormattable("convex/_generated/api.js")).toBe(false);
  });

  test("reads paths from git status, taking a rename's new name", () => {
    const porcelain = " M src/a.ts\n?? src/b.ts\nR  old.ts -> src/c.ts\n";
    expect(changedFiles(porcelain)).toEqual([
      "src/a.ts",
      "src/b.ts",
      "src/c.ts",
    ]);
    expect(changedFiles("")).toEqual([]);
  });
});

describe("findSecret", () => {
  test.each([
    ["Resend API key", fake("re_", 6)],
    ["Clerk secret key", fake("sk_test_", 6)],
    ["GitHub token", fake("ghp_", 9)],
    ["64-char hex secret", "0123456789abcdef".repeat(4)],
    ["private key", "-----BEGIN RSA PRIVATE KEY-----"],
  ])("recognises a %s", (label, value) => {
    expect(findSecret(`please use ${value} for this`)).toBe(label);
  });

  test("lets ordinary prompts and public keys through", () => {
    expect(findSecret("rename the reminders table")).toBeNull();
    expect(findSecret(`the publishable key ${fake("pk_test_", 6)}`)).toBeNull();
    expect(findSecret("commit 0d8d34b touched re_export.ts")).toBeNull();
  });
});

/** Runs a hook script the way Claude Code does: the event as JSON on stdin. */
function runHook(script: string, event: Record<string, unknown>) {
  const result = spawnSync("node", [path.join(HOOKS, script)], {
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
    input: JSON.stringify(event),
  });
  return {
    output: result.stdout ? JSON.parse(result.stdout) : null,
    status: result.status,
    stderr: result.stderr,
  };
}

describe("hook scripts", () => {
  test("guard-bash denies through the PreToolUse decision format", () => {
    const { output, status } = runHook("guard-bash.mjs", {
      hook_event_name: "PreToolUse",
      tool_input: { command: "bun install" },
      tool_name: "Bash",
    });
    expect(status).toBe(0);
    expect(output.hookSpecificOutput).toMatchObject({
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
    });
    expect(output.hookSpecificOutput.permissionDecisionReason).toContain("npm");
  });

  test("guard-bash says nothing about an allowed command", () => {
    const { output, status } = runHook("guard-bash.mjs", {
      tool_input: { command: "npm test" },
      tool_name: "Bash",
    });
    expect({ output, status }).toEqual({ output: null, status: 0 });
  });

  test("guard-files denies an .env file and ignores files outside the project", () => {
    const denied = runHook("guard-files.mjs", {
      tool_input: { file_path: path.join(ROOT, ".env.local") },
      tool_name: "Edit",
    });
    expect(denied.output.hookSpecificOutput.permissionDecision).toBe("deny");

    const outside = runHook("guard-files.mjs", {
      tool_input: { file_path: "/tmp/elsewhere/.env" },
      tool_name: "Write",
    });
    expect(outside.output).toBeNull();
  });

  test("prompt-secrets blocks a prompt carrying a key and passes others", () => {
    const blocked = runHook("prompt-secrets.mjs", {
      prompt: `set the key to ${fake("re_", 6)}`,
    });
    expect(blocked.output.decision).toBe("block");
    expect(blocked.output.reason).toContain("Resend API key");
    // The reason is shown to the user, so it must not repeat the secret.
    expect(blocked.output.reason).not.toContain(fake("re_", 6));

    expect(
      runHook("prompt-secrets.mjs", { prompt: "add a test" }).output
    ).toBeNull();
  });

  test("session-start adds the branch and the rules as context", () => {
    const { output } = runHook("session-start.mjs", { source: "startup" });
    expect(output.hookSpecificOutput.hookEventName).toBe("SessionStart");
    expect(output.hookSpecificOutput.additionalContext).toContain("Branch:");
  });

  test("stop-checks never blocks a stop that a stop hook already continued", () => {
    const { output, status } = runHook("stop-checks.mjs", {
      stop_hook_active: true,
    });
    expect({ output, status }).toEqual({ output: null, status: 0 });
  });

  test("after-edit leaves files outside the project alone", () => {
    const { output, status } = runHook("after-edit.mjs", {
      tool_input: { file_path: "/tmp/elsewhere/notes.ts" },
      tool_name: "Write",
    });
    expect({ output, status }).toEqual({ output: null, status: 0 });
  });
});

describe(".claude/settings.json", () => {
  const settings = JSON.parse(
    readFileSync(path.join(ROOT, ".claude/settings.json"), "utf8")
  ) as {
    hooks: Record<string, { hooks: { command: string; type: string }[] }[]>;
  };

  test("every registered command points at a script that exists", () => {
    const commands = Object.values(settings.hooks)
      .flat()
      .flatMap((group) => group.hooks);
    expect(commands.length).toBeGreaterThan(0);
    for (const { command, type } of commands) {
      expect(type).toBe("command");
      const script = command.split("/.claude/hooks/").at(1);
      expect(script, command).toBeDefined();
      expect(() => readFileSync(path.join(HOOKS, script!))).not.toThrow();
    }
  });
});
