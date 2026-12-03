// PreToolUse (Edit, Write): refuses edits to secrets and generated files.
import { answer, inProject, readEvent } from "./lib.mjs";
import { fileVerdict } from "./rules.mjs";

const event = await readEvent();
const file = inProject(event.tool_input?.file_path);
const reason = file ? fileVerdict(file) : null;
if (reason) {
  answer({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  });
}
