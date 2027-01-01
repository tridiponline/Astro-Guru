import type { NextConfig } from "next";

/**
 * Security headers (audit SEC-10). Every profile and birth date lives in this
 * origin's localStorage, so the policy limits where a script could come from
 * and where data could be sent: only this origin and the Astro Guru API.
 *
 * Pages are prerendered (cacheComponents), so per-request nonces are not
 * possible (see node_modules/next/dist/docs/app/guides/content-security-policy.md);
 * see `script-src` below for what that costs.
 */
const isDev = process.env.NODE_ENV === "development";
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787").origin;

const csp = [
  "default-src 'self'",
  // Next.js streams its page data in inline <script> tags, which a
  // prerendered page cannot mark with a nonce; without 'unsafe-inline' every
  // page breaks (tests/e2e/security-headers.spec.ts shows the violations).
  // Script files stay limited to this origin, and connect-src still stops
  // any script from sending data anywhere but here and the API.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self'",
  // React writes style attributes (chart geometry, theme swatches).
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${apiOrigin}${isDev ? " ws: wss:" : ""}`,
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(apiOrigin.startsWith("https://") ? ["upgrade-insecure-requests"] : []),
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // "Use my location" needs geolocation on this origin; nothing else is used.
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Browsers ignore HSTS over plain HTTP; an operator may add includeSubDomains and preload.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

// `npm run notices` builds once with browser source maps into a separate
// folder, to list exactly the packages the browser receives (audit LIC-1).
const noticesBuild = process.env.ASTRO_NOTICES_BUILD === "1";

const nextConfig: NextConfig = {
  ...(noticesBuild ? { distDir: ".next-notices", productionBrowserSourceMaps: true } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
