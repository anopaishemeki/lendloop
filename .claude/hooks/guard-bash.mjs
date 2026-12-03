// PreToolUse (Bash): refuses commands that break the repo's working rules.
import { answer, git, readEvent } from "./lib.mjs";
import { bashVerdict } from "./rules.mjs";

const event = await readEvent();
const reason = bashVerdict(
  event.tool_input?.command ?? "",
  git("rev-parse", "--abbrev-ref", "HEAD")
);
if (reason) {
  answer({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  });
}
