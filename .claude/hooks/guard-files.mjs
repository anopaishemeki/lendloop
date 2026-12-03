// PreToolUse (Edit, Write): refuses edits to secrets and generated files.
import { deny, inProject, readEvent } from "./lib.mjs";
import { fileVerdict } from "./rules.mjs";

const event = await readEvent();
const file = inProject(event.tool_input?.file_path);
const reason = file ? fileVerdict(file) : null;
if (reason) deny(reason);
