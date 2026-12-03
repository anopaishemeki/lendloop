// What a leaked secret looks like. Shared by the n8n export check
// (`npm run check:n8n`) and the Claude Code prompt hook
// (`.claude/hooks/prompt-secrets.mjs`).

// Unmistakable: a vendor's key prefix, or a private key header.
export const KEY_PATTERNS = [
  ["Resend API key", /\bre_[A-Za-z0-9_]{16,}/u],
  ["Clerk secret key", /\bsk_(?:test|live)_[A-Za-z0-9]{20,}/u],
  ["Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{20,}/u],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/u],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/u],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/u],
];

// Looser shapes. Right for a file that must hold no secrets at all, but too
// broad for a prompt, where a SHA-256 digest or a pasted curl line is normal.
export const SECRET_PATTERNS = [
  ...KEY_PATTERNS,
  ["bearer token", /Bearer\s+[A-Za-z0-9._-]{16,}/u],
  ["64-char hex secret", /\b[0-9a-f]{64}\b/u],
];

/** The label of the first of `patterns` found in `text`, or null. */
export function findSecret(text, patterns = SECRET_PATTERNS) {
  return patterns.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}
