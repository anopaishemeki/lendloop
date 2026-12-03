// UserPromptSubmit: stops a prompt that contains something shaped like a
// credential, so it never reaches the model or the saved transcript.
import { findSecret } from "../../scripts/secret-patterns.mjs";
import { answer, readEvent } from "./lib.mjs";

const { prompt = "" } = await readEvent();
const kind = findSecret(prompt);
if (kind) {
  answer({
    decision: "block",
    reason: `That prompt looks like it contains a ${kind}, so it was not sent and stays out of the transcript. Put the value in .env.local, \`npx convex env set\` or an n8n credential, and refer to it by name.`,
  });
}
