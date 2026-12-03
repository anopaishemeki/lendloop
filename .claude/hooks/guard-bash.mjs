// PreToolUse (Bash): refuses commands that break the repo's working rules.
// This runs before every shell command, so it asks git for the branch only
// when the command commits or pushes.
import { currentBranch, deny, readEvent } from "./lib.mjs";
import { bashVerdict, needsBranch } from "./rules.mjs";

const event = await readEvent();
const command = event.tool_input?.command ?? "";
const reason = bashVerdict(
  command,
  needsBranch(command) ? currentBranch() : null
);
if (reason) deny(reason);
