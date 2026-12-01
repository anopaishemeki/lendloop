import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Next 16.4 otherwise writes AGENTS.md into the repo on every dev start.
  agentRules: false,
  headers: async () => [
    {
      headers: securityHeaders({
        clerkPublishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
        convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
        dev: process.env.NODE_ENV !== "production",
      }),
      source: "/:path*",
    },
  ],
  poweredByHeader: false,
};

export default nextConfig;
