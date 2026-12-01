import { describe, expect, test } from "vitest";
import {
  clerkFrontendOrigin,
  contentSecurityPolicy,
  securityHeaders,
} from "../../src/lib/security-headers";

// Clerk's documented dummy key: base64 of "clerk.included.katydid-92.lcl.dev$".
const KEY = "pk_test_Y2xlcmsuaW5jbHVkZWQua2F0eWRpZC05Mi5sY2wuZGV2JA";
const CLERK = "https://clerk.included.katydid-92.lcl.dev";
const INPUT = {
  clerkPublishableKey: KEY,
  convexUrl: "https://happy-otter-1.convex.cloud",
  dev: false,
};

function directive(policy: string, name: string) {
  const match = policy.split("; ").find((part) => part.startsWith(`${name} `));
  return match?.split(" ").slice(1) ?? [];
}

describe("clerkFrontendOrigin", () => {
  test("decodes the frontend host from a publishable key", () => {
    expect(clerkFrontendOrigin(KEY)).toBe(CLERK);
  });

  test.each([undefined, "", "sk_test_abc", "pk_test_bm90LWEtaG9zdA"])(
    "rejects %s",
    (key) => {
      expect(clerkFrontendOrigin(key)).toBeNull();
    }
  );
});

describe("contentSecurityPolicy", () => {
  const policy = contentSecurityPolicy(INPUT);

  test("limits scripts to the app, Clerk and its bot checks", () => {
    expect(directive(policy, "script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      CLERK,
      "https://cdn.protect.clerk.com",
      "https://challenges.cloudflare.com",
    ]);
  });

  test("lets the browser reach Clerk and Convex, over https and wss", () => {
    const connect = directive(policy, "connect-src");
    expect(connect).toContain(CLERK);
    expect(connect).toContain("https://happy-otter-1.convex.cloud");
    expect(connect).toContain("wss://happy-otter-1.convex.cloud");
    expect(connect).not.toContain("ws:");
  });

  test("forbids framing, plugins and foreign form targets", () => {
    expect(directive(policy, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(policy, "object-src")).toEqual(["'none'"]);
    expect(directive(policy, "form-action")).toEqual(["'self'"]);
    expect(directive(policy, "base-uri")).toEqual(["'self'"]);
    expect(directive(policy, "default-src")).toEqual(["'self'"]);
  });

  test("never allows eval in production, and only adds it for dev", () => {
    expect(policy).not.toContain("'unsafe-eval'");
    const dev = contentSecurityPolicy({ ...INPUT, dev: true });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toContain("ws:");
  });

  test.each([undefined, "not a url"])(
    "still builds a closed policy when the Convex URL is %s",
    (convexUrl) => {
      const bare = contentSecurityPolicy({
        clerkPublishableKey: undefined,
        convexUrl,
        dev: false,
      });
      expect(directive(bare, "default-src")).toEqual(["'self'"]);
      expect(bare).not.toContain("undefined");
      expect(bare).not.toContain("null");
    }
  );
});

describe("securityHeaders", () => {
  test("sends the policy with the other hardening headers", () => {
    const headers = Object.fromEntries(
      securityHeaders(INPUT).map(({ key, value }) => [key, value])
    );
    expect(headers["Content-Security-Policy"]).toBe(
      contentSecurityPolicy(INPUT)
    );
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Permissions-Policy"]).toContain("camera=()");
  });
});
