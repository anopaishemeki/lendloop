// What a leaked secret looks like. Shared by the n8n export check
// (`npm run check:n8n`) and the Claude Code prompt hook
// (`.claude/hooks/prompt-secrets.mjs`).
export const SECRET_PATTERNS = [
  ["Resend API key", /\bre_[A-Za-z0-9_]{16,}/u],
  ["Clerk secret key", /\bsk_(?:test|live)_[A-Za-z0-9]{20,}/u],
  ["Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{20,}/u],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/u],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/u],
  ["bearer token", /Bearer\s+[A-Za-z0-9._-]{16,}/u],
  ["64-char hex secret", /\b[0-9a-f]{64}\b/u],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/u],
];

/** The label of the first pattern found in `text`, or null. */
export function findSecret(text) {
  return SECRET_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}
