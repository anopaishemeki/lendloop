// Response headers for every route, built in next.config.ts. Kept pure (inputs
// in, strings out) so the policy is unit tested.

interface PolicyInput {
  /** `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`; it encodes the Clerk frontend host. */
  clerkPublishableKey: string | undefined;
  /** `NEXT_PUBLIC_CONVEX_URL`. */
  convexUrl: string | undefined;
  /** Next's dev server needs eval and a websocket for hot reload. */
  dev: boolean;
}

const KEY_PREFIX = /^pk_(?:test|live)_/u;

/** A publishable key is `pk_<env>_` + base64 of the frontend API host + "$". */
export function clerkFrontendOrigin(publishableKey: string | undefined) {
  const encoded = publishableKey?.replace(KEY_PREFIX, "");
  if (!encoded || encoded === publishableKey) return null;
  const host = Buffer.from(encoded, "base64").toString("utf8");
  return host.endsWith("$") ? `https://${host.slice(0, -1)}` : null;
}

/** Nothing for a missing or malformed URL, so a bad env value can't break the build. */
function origins(url: string | undefined) {
  if (!(url && URL.canParse(url))) return [];
  const { host } = new URL(url);
  // Convex queries go over a websocket, actions over https.
  return [`https://${host}`, `wss://${host}`];
}

/**
 * Scripts, connections and frames are limited to this app, Clerk and Convex.
 * Inline scripts stay allowed: Next's hydration needs them, and the nonce
 * alternative would make every page render per request (see README, Security).
 */
export function contentSecurityPolicy({
  clerkPublishableKey,
  convexUrl,
  dev,
}: PolicyInput) {
  const clerk = clerkFrontendOrigin(clerkPublishableKey);
  const clerkSources = clerk ? [clerk] : [];
  // Clerk Protect, its fraud and bot detection, loads from its own hosts.
  const protectScript = "https://cdn.protect.clerk.com";
  const protectApi = "https://*.client.protect.clerk.com:*";
  // Cloudflare Turnstile is Clerk's bot check on sign-up.
  const turnstile = "https://challenges.cloudflare.com";

  const directives: Record<string, string[]> = {
    "base-uri": ["'self'"],
    "connect-src": [
      "'self'",
      ...clerkSources,
      ...origins(convexUrl),
      "https://clerk-telemetry.com",
      protectApi,
      ...(dev ? ["ws:"] : []),
    ],
    "default-src": ["'self'"],
    "font-src": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "frame-src": [turnstile],
    "img-src": ["'self'", "data:", "https://img.clerk.com"],
    "object-src": ["'none'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...clerkSources,
      protectScript,
      turnstile,
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "worker-src": ["'self'", "blob:"],
  };

  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

export function securityHeaders(input: PolicyInput) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(input) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    // Older browsers ignore frame-ancestors.
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), geolocation=(), microphone=(), payment=()",
    },
  ];
}
