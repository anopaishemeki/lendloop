// UserPromptSubmit: blocks a prompt that contains a recognisable credential,
// so it is never sent to the model. Only unmistakable shapes are checked
// (vendor key prefixes, private keys): a block erases the prompt, so a false
// alarm on a pasted hash or log line would cost more than it protects.
import { findSecret, KEY_PATTERNS } from "../../scripts/secret-patterns.mjs";
import { answer, readEvent } from "./lib.mjs";

const { prompt = "" } = await readEvent();
const kind = findSecret(prompt, KEY_PATTERNS);
if (kind) {
  answer({
    decision: "block",
    reason: `That prompt looks like it contains a ${kind}, so it was not sent. Put the value in .env.local, \`npx convex env set\` or an n8n credential, and refer to it by name.`,
  });
}
